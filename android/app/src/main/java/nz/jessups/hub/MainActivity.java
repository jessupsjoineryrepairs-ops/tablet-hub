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
    static final String DEFAULT_URL = "http://192.168.4.92:8080", OLD_URL = "http://192.168.4.79:8080";
    private WebView web;
    private SharedPreferences prefs;
    private PermissionRequest pendingMic;
    private boolean triedAway;
    private LinearLayout overlay;
    private TextView msg;
    private SiteWindow sites;
    private final Handler handler = new Handler();
    private boolean failed; // the page that is loading didn't come: what the web view shows then is its own error page
    /** The hub is away for a moment when it updates or the tablet starts: keep asking, so nobody has to tap Try again. */
    private final Runnable again = new Runnable() { public void run() { if (overlay.getVisibility() == View.VISIBLE) load(); } };
    private android.speech.tts.TextToSpeech tts; private boolean ttsReady;
    private final Runnable timeout = new Runnable() { public void run() { failOver("Still trying to reach the hub at " + url() + "..."); } };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("hub", MODE_PRIVATE);
        // The hub moved to the OPPO tablet: a phone still pointed at the old one follows it, once.
        if (!prefs.getBoolean("moved", false)) {
            SharedPreferences.Editor ed = prefs.edit().putBoolean("moved", true);
            if (prefs.getString("url", "").startsWith(OLD_URL)) ed.putString("url", DEFAULT_URL);
            ed.apply();
        }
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
        sites = new SiteWindow(this, root);
        // The whole screen, also beside the camera: without this Android leaves a black strip along the top of a phone.
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 28) root.setOnApplyWindowInsetsListener((v, in) -> {
            android.view.DisplayCutout c = in.getDisplayCutout();
            cut = c == null ? new int[4] : new int[]{c.getSafeInsetTop(), c.getSafeInsetRight(), c.getSafeInsetBottom(), c.getSafeInsetLeft()};
            sites.keepClear(cut); tellCut();
            // Full screen, Android doesn't make room for the keyboard by itself.
            if (Build.VERSION.SDK_INT >= 30) v.setPadding(0, 0, 0, in.getInsets(android.view.WindowInsets.Type.ime()).bottom);
            return in;
        });
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100); // Android's large-text setting would push the hub's pages off the screen
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        if (Build.VERSION.SDK_INT >= 29) s.setForceDark(WebSettings.FORCE_DARK_OFF);
        // Lets the hub's Settings → Phone show whether this phone sends its messages, and open Android's switch for it.
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface public boolean noticeAccess() {
                String on = android.provider.Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
                return on != null && on.contains(getPackageName() + "/");
            }
            // The real YouTube, Spotify… in a window on top of the hub (public/drawer.js).
            @android.webkit.JavascriptInterface public void openSite(String id, String name, String url, boolean play) { runOnUiThread(() -> sites.show(id, name, url, play)); }
            @android.webkit.JavascriptInterface public void preloadSite(String id, String url) { runOnUiThread(() -> sites.preload(id, url)); }
            @android.webkit.JavascriptInterface public void closeSite() { runOnUiThread(() -> sites.close()); }
            // The installed apps themselves (public/drawer.js): "ok", "pinned" (Android won't open another app then) or "missing".
            @android.webkit.JavascriptInterface public String openApp(String pkg, String play) { return openApp1(pkg, play); }
            @android.webkit.JavascriptInterface public boolean isHome() { return isHome1(); }
            @android.webkit.JavascriptInterface public void makeHome() {
                getPackageManager().setComponentEnabledSetting(new android.content.ComponentName(MainActivity.this, getPackageName() + ".HomeScreen"), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
                try { startActivity(new android.content.Intent(android.provider.Settings.ACTION_HOME_SETTINGS)); }
                catch (Exception e) { try { startActivity(new android.content.Intent(android.provider.Settings.ACTION_SETTINGS)); } catch (Exception ignored) { } }
            }
            // Nova's spare voice: a page inside an app has no voice of its own.
            @android.webkit.JavascriptInterface public void say(String text, float volume) { runOnUiThread(() -> say1(text, volume)); }
            // This app can use the camera (the hub's Settings offers an update when this is missing).
            @android.webkit.JavascriptInterface public boolean hasCamera() { return true; }
            // Talking through the tablet: the phone's microphone, handed to the hub's page as it comes (window.hubMic).
            @android.webkit.JavascriptInterface public void micStart() { runOnUiThread(() -> micStart1()); }
            @android.webkit.JavascriptInterface public void micStop() { micStop1(); }
            // The speaker button at the top of the hub: this tablet's volume, 0-100.
            @android.webkit.JavascriptInterface public int volume() {
                android.media.AudioManager a = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int m = android.media.AudioManager.STREAM_MUSIC;
                return Math.round(100f * a.getStreamVolume(m) / a.getStreamMaxVolume(m));
            }
            @android.webkit.JavascriptInterface public void setVolume(int pct) {
                android.media.AudioManager a = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int m = android.media.AudioManager.STREAM_MUSIC, max = a.getStreamMaxVolume(m);
                int v = pct <= 0 ? 0 : Math.max(1, Math.min(max, Math.round(pct * max / 100f)));
                try { a.setStreamVolume(m, v, 0); } catch (SecurityException e) { /* do not disturb */ }
            }
            // Music from another app on this tablet (Spotify): what is known about it, and its buttons. The page works out what to show (public/playing.js).
            @android.webkit.JavascriptInterface public String music() { return music1(); }
            @android.webkit.JavascriptInterface public void musicKey(String k) {
                int c = "pause".equals(k) ? android.view.KeyEvent.KEYCODE_MEDIA_PAUSE : "resume".equals(k) ? android.view.KeyEvent.KEYCODE_MEDIA_PLAY
                    : "next".equals(k) ? android.view.KeyEvent.KEYCODE_MEDIA_NEXT : "previous".equals(k) ? android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS : 0;
                if (c == 0) return;
                android.media.AudioManager a = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                a.dispatchMediaKeyEvent(new android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, c));
                a.dispatchMediaKeyEvent(new android.view.KeyEvent(android.view.KeyEvent.ACTION_UP, c));
            }
            // How bright the light behind the screen is while the hub is showing: 0-100, or -1 for what the tablet is set to (the hub's night mode).
            @android.webkit.JavascriptInterface public void screenLight(int pct) { runOnUiThread(() -> light1(pct)); }
            // Nova is listening or answering: Android turns the music of other apps down, and up again afterwards.
            @android.webkit.JavascriptInterface public void dimMusic(boolean on) { runOnUiThread(() -> dim1(on)); }
            // The pause button did nothing: take the sound over for a moment, as a new player would. Whatever was playing stops, and stays stopped.
            @android.webkit.JavascriptInterface public void hushMusic() { runOnUiThread(() -> hush1()); }
            @android.webkit.JavascriptInterface public void openNoticeAccess() {
                try { startActivity(new android.content.Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")); } catch (Exception ignored) { }
            }
        }, "HubApp");
        web.setWebViewClient(new WebViewClient() {
            // The hub's own page stays put: a link to another site opens in the window on top of it.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                android.net.Uri u = r.getUrl();
                if (!r.isForMainFrame() || isHub(u)) return false;
                if ("https".equals(u.getScheme())) sites.show("page", u.getHost(), u.toString(), false);
                else try { startActivity(android.content.Intent.parseUri(u.toString(), android.content.Intent.URI_INTENT_SCHEME)); } catch (Exception ignored) { }
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { failed = true; failOver("Can't reach the hub at " + cur + "\n\nCheck the phone is on your home Wi-Fi, or set the away address."); }
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, android.webkit.WebResourceResponse e) {
                if (r.isForMainFrame()) { failed = true; showProblem("The hub at " + url() + " answered with an error (" + e.getStatusCode() + ")."); }
            }
            @Override public void onPageCommitVisible(WebView v, String u) { tellCut(); }
            @Override public void onPageFinished(WebView v, String u) {
                handler.removeCallbacks(timeout); tellCut();
                if (!failed && u != null && u.startsWith("http")) { handler.removeCallbacks(again); overlay.setVisibility(View.GONE); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Lets a page pick or take a photo (Rooms → Room photo).
            @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams p) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = cb;
                boolean many = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE, image = false;
                for (String t : p.getAcceptTypes()) if (t != null && t.startsWith("image/")) image = true;
                android.content.Intent i;
                if (image && Build.VERSION.SDK_INT >= 33) { // straight to the phone's own photos
                    i = new android.content.Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*");
                    if (many) i.putExtra(android.provider.MediaStore.EXTRA_PICK_IMAGES_MAX, Math.min(100, android.provider.MediaStore.getPickImagesMaxLimit()));
                } else if (image) i = new android.content.Intent(android.content.Intent.ACTION_GET_CONTENT).addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(android.content.Intent.EXTRA_ALLOW_MULTIPLE, many);
                else i = p.createIntent();
                try { startActivityForResult(i, 7); }
                catch (Exception e) {
                    try { startActivityForResult(p.createIntent(), 7); } catch (Exception e2) { filePick = null; return false; }
                }
                return true;
            }
            @Override public void onPermissionRequest(final PermissionRequest r) {
                // Spotify's player inside the hub needs copy protection; the microphone and camera are only for the hub's own page.
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(x)) { r.grant(new String[]{x}); return; }
                if (!isHub(r.getOrigin())) { r.deny(); return; }
                java.util.List<String> need = new java.util.ArrayList<>();
                for (String x : r.getResources()) {
                    String perm = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x) ? Manifest.permission.CAMERA : PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x) ? Manifest.permission.RECORD_AUDIO : null;
                    if (perm != null && checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED) need.add(perm);
                }
                if (!need.isEmpty()) {
                    if (pendingMic != null) pendingMic.deny();
                    pendingMic = r; requestPermissions(need.toArray(new String[0]), 1);
                } else r.grant(r.getResources());
            }
        });
        hearSpotify();
        findLocalHub();
    }

    // Spotify tells other apps on the tablet what it plays, when "Device Broadcast Status" is on in its settings. Only the song is kept, and only here.
    private volatile String song = "", singer = "";
    private volatile boolean songOn, soundThen;
    private volatile long songAt, songPos, songLen, backAt;
    private android.content.BroadcastReceiver spotify;
    private void hearSpotify() {
        spotify = new android.content.BroadcastReceiver() {
            @Override public void onReceive(android.content.Context c, android.content.Intent i) {
                try {
                    if (i.getStringExtra("track") != null) { song = i.getStringExtra("track"); singer = i.getStringExtra("artist") == null ? "" : i.getStringExtra("artist"); }
                    if (i.hasExtra("length")) songLen = i.getIntExtra("length", 0);
                    if (i.hasExtra("playing")) songOn = i.getBooleanExtra("playing", false);
                    songPos = Math.max(0, i.getIntExtra("playbackPosition", 0));
                    songAt = i.getLongExtra("timeSent", System.currentTimeMillis());
                } catch (RuntimeException e) { return; } // not what was expected: the plain card still works
                web.evaluateJavascript("window.HubMedia&&HubMedia.look&&HubMedia.look()", null);
            }
        };
        android.content.IntentFilter f = new android.content.IntentFilter("com.spotify.music.playbackstatechanged");
        f.addAction("com.spotify.music.metadatachanged");
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(spotify, f, RECEIVER_EXPORTED); else registerReceiver(spotify, f);
    }
    private android.media.AudioFocusRequest dim;
    private final Runnable undim = () -> dim1(false); // should the page ever forget
    private void dim1(boolean on) {
        if (Build.VERSION.SDK_INT < 26) return;
        android.media.AudioManager a = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
        handler.removeCallbacks(undim);
        if (on) {
            handler.postDelayed(undim, 20000);
            if (dim != null) return; // asked for once: asking again would turn her own voice down
            android.media.AudioFocusRequest r = new android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ASSISTANT).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener(c -> { }).build();
            if (a.requestAudioFocus(r) == android.media.AudioManager.AUDIOFOCUS_REQUEST_GRANTED) dim = r;
        } else if (dim != null) { a.abandonAudioFocusRequest(dim); dim = null; }
    }
    private final Runnable unlight = () -> light1(-1); // should the page ever forget
    private void light1(int pct) {
        handler.removeCallbacks(unlight);
        boolean low = pct >= 0 && !sites.showing(); // a film in a window on top of the hub isn't turned down
        float want = low ? Math.max(0.001f, Math.min(1f, pct / 100f)) : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE; // not 0: some screens go off at that
        WindowManager.LayoutParams p = getWindow().getAttributes();
        if (p.screenBrightness != want) { p.screenBrightness = want; getWindow().setAttributes(p); }
        if (low) handler.postDelayed(unlight, 60000);
    }
    @Override public void onUserInteraction() { super.onUserInteraction(); light1(-1); } // any touch: bright at once
    private void hush1() {
        if (Build.VERSION.SDK_INT < 26) return;
        android.media.AudioManager a = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
        android.media.AudioFocusRequest r = new android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setOnAudioFocusChangeListener(c -> { }).build();
        a.requestAudioFocus(r);
        handler.postDelayed(() -> a.abandonAudioFocusRequest(r), 800);
    }
    private boolean sound() { return ((android.media.AudioManager) getSystemService(AUDIO_SERVICE)).isMusicActive(); }
    private String music1() {
        try {
            return new org.json.JSONObject().put("active", sound()).put("back", soundThen).put("backAt", backAt)
                .put("title", song).put("artist", singer).put("playing", songOn).put("at", songAt).put("pos", songPos).put("length", songLen).toString();
        } catch (org.json.JSONException e) { return "{}"; }
    }

    private int[] cut = new int[4]; // how far the camera hole reaches in from the top, right, bottom and left
    /** The hub's page keeps its buttons clear of the camera hole (--sat and friends in public/style.css). */
    private void tellCut() {
        if (Build.VERSION.SDK_INT < 28) return;
        String[] names = {"--sat", "--sar", "--sab", "--sal"};
        float d = getResources().getDisplayMetrics().density;
        StringBuilder js = new StringBuilder("(function(s){");
        for (int i = 0; i < 4; i++) js.append("s.setProperty('").append(names[i]).append("','").append((int) Math.ceil(cut[i] / d)).append("px');");
        web.evaluateJavascript(js.append("})(document.documentElement.style)").toString(), null);
    }

    private void say1(String text, float volume) {
        Runnable speak = () -> {
            Bundle b = new Bundle(); b.putFloat(android.speech.tts.TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0f, Math.min(1f, volume)));
            tts.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, b, "nova");
        };
        if (tts != null) { if (ttsReady) speak.run(); return; }
        tts = new android.speech.tts.TextToSpeech(this, ok -> runOnUiThread(() -> { ttsReady = ok == android.speech.tts.TextToSpeech.SUCCESS; if (ttsReady) speak.run(); else tts = null; }));
    }
    @Override protected void onDestroy() { dim1(false); handler.removeCallbacksAndMessages(null); if (tts != null) tts.shutdown(); if (spotify != null) unregisterReceiver(spotify); super.onDestroy(); }

    private static final java.util.List<String> APPS = java.util.Arrays.asList("com.spotify.music", "com.netflix.mediaclient", "com.google.android.youtube", "com.google.android.apps.bard");

    /** Opens one of the apps the hub has a tile for, or its Play Store page; play: what Spotify should look for and play by itself. */
    private String openApp1(String pkg, String play) {
        if (!APPS.contains(pkg)) return "missing";
        android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
        if (am.getLockTaskModeState() != android.app.ActivityManager.LOCK_TASK_MODE_NONE) return "pinned";
        android.content.Intent open = getPackageManager().getLaunchIntentForPackage(pkg);
        try {
            if (open == null) {
                startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=" + pkg)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
                return "missing";
            }
            if (play != null && !play.isEmpty()) try {
                startActivity(new android.content.Intent(android.provider.MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).setPackage(pkg).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(android.provider.MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*").putExtra(android.app.SearchManager.QUERY, play));
                return "ok";
            } catch (android.content.ActivityNotFoundException e) { /* just open it */ }
            startActivity(open);
            return "ok";
        } catch (Exception e) { return "missing"; }
    }

    private boolean isHome1() {
        android.content.pm.ResolveInfo r = getPackageManager().resolveActivity(new android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
        return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
    }

    private volatile Thread mic;
    private void micStart1() {
        if (!isHub(android.net.Uri.parse(String.valueOf(web.getUrl())))) return;
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 9); return; }
        micStop1();
        Thread t = new Thread(() -> {
            android.media.AudioRecord a = null;
            try {
                int min = android.media.AudioRecord.getMinBufferSize(16000, android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT);
                // VOICE_COMMUNICATION: the phone takes its own speaker's sound back out of the microphone.
                a = new android.media.AudioRecord(android.media.MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000, android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 12800));
                a.startRecording();
                byte[] b = new byte[3200]; // a tenth of a second
                while (mic == Thread.currentThread()) {
                    int n = a.read(b, 0, b.length);
                    if (n < 0) throw new IllegalStateException("read " + n);
                    if (n > 0) toPage(android.util.Base64.encodeToString(b, 0, n, android.util.Base64.NO_WRAP), "");
                }
            } catch (Exception e) { if (mic == Thread.currentThread()) toPage("", "The microphone wouldn't start. Another app may be using it."); }
            finally { if (a != null) a.release(); }
        });
        mic = t; t.start();
    }
    private void micStop1() { mic = null; }
    private void toPage(String sound, String error) { runOnUiThread(() -> web.evaluateJavascript("window.hubMic&&hubMic(\"" + sound + "\",\"" + error + "\")", null)); }

    private boolean isHub(android.net.Uri u) {
        String h = u == null ? null : u.getHost();
        return h != null && (h.equals("localhost") || h.equals("127.0.0.1") || h.equals(android.net.Uri.parse(cur).getHost()));
    }

    // On the tablet the hub runs on, use it directly (the microphone only works that way); elsewhere the saved address.
    private void findLocalHub() {
        if (prefs.contains("url")) { load(); return; }
        new Thread(() -> {
            boolean here = false;
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL("http://127.0.0.1:8080/health").openConnection();
                c.setConnectTimeout(1500); c.setReadTimeout(4000);
                here = c.getResponseCode() == 200; c.disconnect();
            } catch (Exception ignored) { }
            final boolean found = here;
            runOnUiThread(() -> { if (found) prefs.edit().putString("url", "http://localhost:8080").apply(); load(); });
        }).start();
    }

    private String cur = DEFAULT_URL;

    private void load() { triedAway = false; start(url()); }

    private void start(String u) {
        cur = u; failed = false; watchWifi(); pickNetwork();
        msg.setText("Connecting to the hub...");
        overlay.setVisibility(View.VISIBLE);
        handler.removeCallbacks(timeout); handler.removeCallbacks(again);
        handler.postDelayed(timeout, triedAway || away().isEmpty() ? 12000 : 5000);
        // Only a wall tablet keeps its screen on; a phone switches off as usual.
        boolean wall = u.startsWith("http://localhost") || u.startsWith("http://127.0.0.1") || getResources().getConfiguration().smallestScreenWidthDp >= 720;
        if (wall) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web.loadUrl(u);
    }

    // Home address first; if it doesn't answer quickly, try the away (Tailscale) address.
    private void failOver(String text) {
        if (!triedAway && !away().isEmpty() && !cur.equals(away())) { triedAway = true; start(away()); }
        else showProblem(text);
    }

    private String away() { return prefs.getString("away", ""); }

    // A phone whose Wi-Fi has no internet (its internet is blocked, or eero is down) sends everything over mobile data, and the hub, which is
    // only on the home Wi-Fi, can't be reached that way. So while the app is open, the hub's home address goes over the Wi-Fi.
    private android.net.Network wifi, viaWifi;
    private boolean shown, onData; // the phone is using mobile data (and no VPN such as Tailscale)
    private android.net.ConnectivityManager.NetworkCallback wifiWatch, dataWatch;
    static boolean homeAddress(String host) { return host != null && host.matches("(192\\.168|10\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}"); }
    private void watchWifi() {
        if (!shown || wifiWatch != null || !homeAddress(android.net.Uri.parse(url()).getHost())) return;
        android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        wifiWatch = new android.net.ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(android.net.Network n) { runOnUiThread(() -> { if (wifiWatch != this) return; wifi = n; if (!pickNetwork() && failed && overlay.getVisibility() == View.VISIBLE) load(); }); }
            @Override public void onLost(android.net.Network n) { runOnUiThread(() -> { if (wifiWatch == this && n.equals(wifi)) { wifi = null; pickNetwork(); } }); }
        };
        dataWatch = new android.net.ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(android.net.Network n, android.net.NetworkCapabilities c) {
                boolean data = c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) && !c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN);
                runOnUiThread(() -> { if (dataWatch == this && data != onData) { onData = data; pickNetwork(); } });
            }
        };
        try {
            // Asking for the Wi-Fi (not just watching it) keeps the phone from dropping it while the app is open.
            cm.requestNetwork(new android.net.NetworkRequest.Builder().addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI).build(), wifiWatch);
            cm.registerDefaultNetworkCallback(dataWatch);
        } catch (RuntimeException e) { android.util.Log.w("hub", "network watch", e); unwatchWifi(); }
    }
    /** Puts the app on the Wi-Fi, or back on whatever the phone uses. True if that changed and the hub is being tried again. */
    private boolean pickNetwork() {
        android.net.Network want = wifi != null && onData && homeAddress(android.net.Uri.parse(cur).getHost()) ? wifi : null;
        if (want == null ? viaWifi == null : want.equals(viaWifi)) return false;
        android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (!cm.bindProcessToNetwork(want)) return false;
        viaWifi = want;
        if (want == null || overlay.getVisibility() != View.VISIBLE) return false; // an open page connects again by itself
        handler.removeCallbacks(again); handler.postDelayed(again, 100);
        return true;
    }
    private void unwatchWifi() {
        android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        for (android.net.ConnectivityManager.NetworkCallback c : new android.net.ConnectivityManager.NetworkCallback[]{wifiWatch, dataWatch})
            if (c != null) try { cm.unregisterNetworkCallback(c); } catch (RuntimeException ignored) { /* never got registered */ }
        wifiWatch = dataWatch = null; wifi = null; onData = false;
        if (viaWifi != null) { cm.bindProcessToNetwork(null); viaWifi = null; }
    }
    @Override protected void onStart() { super.onStart(); shown = true; watchWifi(); }
    @Override protected void onStop() { super.onStop(); shown = false; unwatchWifi(); }

    private void showProblem(String text) {
        if (wifiWatch != null && wifi == null && away().isEmpty()) text = "This phone isn't on Wi-Fi.\n\nThe hub is on your home Wi-Fi. Turn Wi-Fi on and it will open by itself.";
        handler.removeCallbacks(timeout);
        msg.setText(text);
        overlay.setVisibility(View.VISIBLE);
        handler.removeCallbacks(again); handler.postDelayed(again, 8000);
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
        if (code == 7 && filePick != null) {
            // Several photos come back as a list, which parseResult() drops.
            android.net.Uri[] got = null;
            android.content.ClipData c = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (c != null && c.getItemCount() > 0) { got = new android.net.Uri[c.getItemCount()]; for (int i = 0; i < got.length; i++) got[i] = c.getItemAt(i).getUri(); }
            else got = WebChromeClient.FileChooserParams.parseResult(result, data);
            filePick.onReceiveValue(got); filePick = null;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
        if (code == 9) { if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) micStart1(); else toPage("", "The microphone isn't allowed for the Home app."); return; }
        if (pendingMic != null) { boolean all = g.length > 0; for (int x : g) all &= x == PackageManager.PERMISSION_GRANTED; if (all) pendingMic.grant(pendingMic.getResources()); else pendingMic.deny(); pendingMic = null; }
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override public void onBackPressed() { if (sites.back()) return; if (web.canGoBack()) web.goBack(); else if (!isHome1()) super.onBackPressed(); }
    @Override protected void onPause() { super.onPause(); micStop1(); handler.removeCallbacks(again); web.onPause(); }
    @Override protected void onResume() { super.onResume(); soundThen = sound(); backAt = System.currentTimeMillis(); web.onResume(); if (overlay.getVisibility() == View.VISIBLE) { handler.removeCallbacks(again); handler.postDelayed(again, failed ? 500 : 8000); } SceneWidget.refresh(this, null); } // picks up scene changes
}
