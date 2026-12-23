package nz.jessups.hub;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The real YouTube, Spotify, Google… websites in a window on top of the hub. They are part of this app, so they open while the
 * tablet is pinned to it, and Close is always one tap back to the hub. A window that has been opened stays loaded, so the next
 * time it is there at once. Must be used on the main thread.
 */
class SiteWindow {
    private static final int MAX = 4; // sites kept loaded
    private static final String PLAY = "(function(){var n=0,t=setInterval(function(){var b=document.querySelector('[data-testid=\"top-result-card\"] [data-testid=\"play-button\"]')"
        + "||document.querySelector('main [data-testid=\"play-button\"]');if(b){clearInterval(t);b.click();}else if(++n>40)clearInterval(t);},500);})()";

    private final Activity act;
    private final FrameLayout root, scrim, holder;
    private final TextView title;
    private final Map<String, WebView> sites = new LinkedHashMap<>(8, 0.75f, true); // least recently used first
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String open; // which site is showing
    private String playIn; // press play in this one once it has loaded
    private View full; private WebChromeClient.CustomViewCallback fullDone;

    SiteWindow(Activity a, FrameLayout root) {
        act = a; this.root = root;
        scrim = new FrameLayout(a);
        scrim.setBackgroundColor(Color.parseColor("#B0000000"));
        scrim.setVisibility(View.GONE);
        scrim.setOnClickListener(v -> close()); // the edge around the window
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setClickable(true);
        GradientDrawable bg = new GradientDrawable(); bg.setColor(Color.parseColor("#14161d")); bg.setCornerRadius(dp(18));
        box.setBackground(bg); box.setClipToOutline(true);
        LinearLayout bar = new LinearLayout(a);
        bar.setGravity(Gravity.CENTER_VERTICAL); bar.setPadding(dp(10), dp(6), dp(10), dp(6));
        title = new TextView(a); title.setTextColor(Color.WHITE); title.setTextSize(18); title.setGravity(Gravity.CENTER);
        bar.addView(button("←  Back", "#2a2e3a", v -> { WebView w = sites.get(open); if (w != null && w.canGoBack()) w.goBack(); else close(); }));
        bar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(button("✕  Close", "#6d5ef0", v -> close()));
        box.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        holder = new FrameLayout(a);
        box.addView(holder, new LinearLayout.LayoutParams(-1, 0, 1));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-1, -1); p.setMargins(dp(14), dp(14), dp(14), dp(14));
        scrim.addView(box, p);
        root.addView(scrim, new FrameLayout.LayoutParams(-1, -1));
    }

    private int dp(int n) { return Math.round(n * act.getResources().getDisplayMetrics().density); }

    private TextView button(String text, String color, View.OnClickListener tap) {
        TextView b = new TextView(act);
        b.setText(text); b.setTextColor(Color.WHITE); b.setTextSize(18); b.setGravity(Gravity.CENTER);
        b.setPadding(dp(22), 0, dp(22), 0); b.setMinHeight(dp(48)); b.setMinimumHeight(dp(48));
        GradientDrawable g = new GradientDrawable(); g.setColor(Color.parseColor(color)); g.setCornerRadius(dp(14)); b.setBackground(g);
        b.setOnClickListener(tap);
        return b;
    }

    boolean showing() { return open != null; }

    /** Not under the camera hole (top, right, bottom, left). */
    void keepClear(int[] c) { scrim.setPadding(c[3], c[0], c[1], c[2]); }

    void show(String id, String name, String url, boolean play) {
        if (!url.startsWith("https://")) return;
        if (open != null && !open.equals(id)) rest(open);
        WebView w = sites.get(id);
        boolean fresh = w == null;
        if (fresh) w = make(id);
        for (WebView x : sites.values()) if (x != w) x.setVisibility(View.GONE);
        open = id; playIn = play ? id : null;
        title.setText(name);
        w.onResume(); w.setVisibility(View.VISIBLE);
        // An already loaded site comes back as it was left; a particular page (a video, a search) is always opened.
        if (fresh || !url.equals(w.getTag())) w.loadUrl(url);
        if (fresh) w.setTag(url);
        scrim.setVisibility(View.VISIBLE); scrim.bringToFront();
        w.requestFocus();
    }

    /** Loads a site quietly so the first tap is quick too. */
    void preload(String id, String url) {
        if (!url.startsWith("https://") || sites.containsKey(id)) return;
        final WebView w = make(id);
        w.setVisibility(View.GONE); w.setTag(url); w.loadUrl(url);
        handler.postDelayed(() -> { if (!id.equals(open) && sites.get(id) == w && !keepsPlaying(id)) w.onPause(); }, 20000);
    }

    void close() {
        if (full != null) { leaveFull(); return; }
        if (open == null) return;
        rest(open);
        open = null; playIn = null;
        scrim.setVisibility(View.GONE);
    }

    /** Back button. True when it was used here. */
    boolean back() {
        if (full != null) { leaveFull(); return true; }
        if (open == null) return false;
        WebView w = sites.get(open);
        if (w != null && w.canGoBack()) w.goBack(); else close();
        return true;
    }

    private static boolean keepsPlaying(String id) { return "spotify".equals(id); } // music goes on when its window is closed

    private void rest(String id) {
        final WebView w = sites.get(id);
        if (w == null || keepsPlaying(id)) return;
        w.evaluateJavascript("document.querySelectorAll('video,audio').forEach(function(v){v.pause()})", null);
        handler.postDelayed(() -> { if (!id.equals(open) && sites.get(id) == w) w.onPause(); }, 600);
    }

    private void leaveFull() {
        if (full == null) return;
        root.removeView(full); full = null;
        if (fullDone != null) fullDone.onCustomViewHidden();
        fullDone = null;
    }

    private void drop(String id) {
        WebView w = sites.remove(id);
        if (w != null) { holder.removeView(w); w.destroy(); }
    }

    private WebView make(final String id) {
        if (sites.size() >= MAX) for (Iterator<String> it = new java.util.ArrayList<>(sites.keySet()).iterator(); it.hasNext(); ) {
            String k = it.next();
            if (!k.equals(open) && !keepsPlaying(k)) { drop(k); break; }
        }
        final WebView w = new WebView(act);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true);
        s.setUserAgentString(agent(WebSettings.getDefaultUserAgent(act), "spotify".equals(id) || "netflix".equals(id) || "family".equals(id))); // (the phone version of Maps has no location sharing)
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true); // signing in often goes through another site
        w.setBackgroundColor(Color.parseColor("#14161d"));
        w.setWebViewClient(new WebViewClient() {
            // Links into other apps can't open while pinned (and would leave the hub): stay on the website.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("http://") || u.startsWith("https://")) return false;
                if (u.startsWith("intent:")) try {
                    String back = android.content.Intent.parseUri(u, android.content.Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url");
                    if (back != null && back.startsWith("https://") && !back.contains("play.google.com")) v.loadUrl(back);
                } catch (Exception ignored) { }
                return true;
            }
            @Override public void onPageFinished(WebView v, String u) {
                if (id.equals(playIn)) { playIn = null; v.evaluateJavascript(PLAY, null); }
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (id.equals(open)) { open = null; scrim.setVisibility(View.GONE); }
                drop(id);
                return true; // Android would close the whole app otherwise
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            // Spotify and Netflix need the tablet's copy protection to play. Nothing else is given: no microphone, no camera.
            @Override public void onPermissionRequest(PermissionRequest r) {
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(x)) { r.grant(new String[]{x}); return; }
                r.deny();
            }
            @Override public void onShowCustomView(View v, CustomViewCallback cb) {
                leaveFull();
                full = v; fullDone = cb; v.setBackgroundColor(Color.BLACK);
                root.addView(v, new FrameLayout.LayoutParams(-1, -1));
            }
            @Override public void onHideCustomView() { leaveFull(); }
            @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }
        });
        holder.addView(w, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        sites.put(id, w);
        return w;
    }

    /** The browser name sites see: Chrome, not "a web page inside an app"; as a computer where the phone site won't play. */
    static String agent(String base, boolean computer) {
        Matcher m = Pattern.compile("Chrome/([\\d.]+)").matcher(base);
        if (computer) return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + (m.find() ? m.group(1) : "140.0.0.0") + " Safari/537.36";
        return base.replace("; wv", "").replace("Version/4.0 ", "");
    }
}
