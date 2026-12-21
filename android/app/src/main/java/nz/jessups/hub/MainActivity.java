package nz.jessups.hub;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Full-screen window onto the Home hub. No browser bars, works over plain http. */
public class MainActivity extends Activity {
    static final String DEFAULT_URL = "http://192.168.4.79:8080";
    private WebView web;
    private SharedPreferences prefs;
    private PermissionRequest pendingMic;
    private boolean triedAway;
    private LinearLayout overlay;
    private TextView msg;
    private final Handler handler = new Handler();
    private final Runnable timeout = new Runnable() { public void run() { failOver("Still trying to reach the hub at " + url() + "..."); } };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("hub", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0f1115"));
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0f1115"));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        overlay = new LinearLayout(this);
        overlay.setOrientation(LinearLayout.VERTICAL);
        overlay.setGravity(Gravity.CENTER);
        overlay.setPadding(48, 48, 48, 48);
        overlay.setBackgroundColor(Color.parseColor("#0f1115"));
        msg = new TextView(this);
        msg.setTextColor(Color.WHITE); msg.setTextSize(20); msg.setGravity(Gravity.CENTER);
        msg.setText("Connecting to the hub...");
        overlay.addView(msg);
        Button retry = new Button(this); retry.setText("Try again");
        retry.setOnClickListener(v -> load());
        Button change = new Button(this); change.setText("Change address");
        change.setOnClickListener(v -> askAddress());
        overlay.addView(retry); overlay.addView(change);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        if (Build.VERSION.SDK_INT >= 29) s.setForceDark(WebSettings.FORCE_DARK_OFF);
        // Lets the hub's Settings → Phone show whether this phone sends its messages, and open Android's switch for it.
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface public boolean noticeAccess() {
                String on = android.provider.Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
                return on != null && on.contains(getPackageName() + "/");
            }
            @android.webkit.JavascriptInterface public void openNoticeAccess() {
                try { startActivity(new android.content.Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")); } catch (Exception ignored) { }
            }
        }, "HubApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) failOver("Can't reach the hub at " + cur + "\n\nCheck the phone is on your home Wi-Fi, or set the away address.");
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, android.webkit.WebResourceResponse e) {
                if (r.isForMainFrame()) showProblem("The hub at " + url() + " answered with an error (" + e.getStatusCode() + ").");
            }
            @Override public void onPageFinished(WebView v, String u) {
                handler.removeCallbacks(timeout);
                if (u != null && u.startsWith("http")) overlay.setVisibility(View.GONE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Lets a page pick or take a photo (Rooms → Room photo).
            @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams p) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = cb;
                try { startActivityForResult(p.createIntent(), 7); } catch (Exception e) { filePick = null; return false; }
                return true;
            }
            @Override public void onPermissionRequest(final PermissionRequest r) {
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingMic = r; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
                } else r.grant(r.getResources());
            }
        });
        load();
    }

    private String cur = DEFAULT_URL;

    private void load() { triedAway = false; start(url()); }

    private void start(String u) {
        cur = u;
        msg.setText("Connecting to the hub...");
        overlay.setVisibility(View.VISIBLE);
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, triedAway || away().isEmpty() ? 12000 : 5000);
        web.loadUrl(u);
    }

    // Home address first; if it doesn't answer quickly, try the away (Tailscale) address.
    private void failOver(String text) {
        if (!triedAway && !away().isEmpty() && !cur.equals(away())) { triedAway = true; start(away()); }
        else showProblem(text);
    }

    private String away() { return prefs.getString("away", ""); }

    private void showProblem(String text) {
        handler.removeCallbacks(timeout);
        msg.setText(text);
        overlay.setVisibility(View.VISIBLE);
    }

    private String url() { return prefs.getString("url", DEFAULT_URL); }

    private void askAddress() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(40, 16, 40, 0);
        final EditText home = new EditText(this); home.setHint("Home address"); home.setText(url());
        final EditText awayIn = new EditText(this); awayIn.setHint("Away address (Tailscale, 100.x.x.x:8080)"); awayIn.setText(away());
        box.addView(home); box.addView(awayIn);
        new AlertDialog.Builder(this).setTitle("Hub addresses").setView(box)
            .setPositiveButton("Save", (d, w) -> {
                prefs.edit().putString("url", fix(home.getText().toString())).putString("away", fix(awayIn.getText().toString())).apply();
                load();
                SceneWidget.refresh(this, null); // the widget uses the same addresses
            })
            .setNegativeButton("Cancel", null).show();
    }

    private String fix(String u) { u = u.trim(); if (u.isEmpty()) return u; return u.startsWith("http") ? u : "http://" + u; }

    private android.webkit.ValueCallback<android.net.Uri[]> filePick;
    @Override protected void onActivityResult(int code, int result, android.content.Intent data) {
        super.onActivityResult(code, result, data);
        if (code == 7 && filePick != null) { filePick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); filePick = null; }
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
        if (pendingMic != null) { if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) pendingMic.grant(pendingMic.getResources()); else pendingMic.deny(); pendingMic = null; }
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); SceneWidget.refresh(this, null); } // picks up scene changes
}
