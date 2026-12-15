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
    private static final String DEFAULT_URL = "http://192.168.4.79:8080";
    private WebView web;
    private SharedPreferences prefs;
    private PermissionRequest pendingMic;
    private LinearLayout overlay;
    private TextView msg;
    private final Handler handler = new Handler();
    private final Runnable timeout = new Runnable() { public void run() { showProblem("Still trying to reach the hub at " + url() + "..."); } };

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
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showProblem("Can't reach the hub at " + url() + "\n\nCheck the phone is on your home Wi-Fi.");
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
            @Override public void onPermissionRequest(final PermissionRequest r) {
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingMic = r; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
                } else r.grant(r.getResources());
            }
        });
        load();
    }

    private void load() {
        msg.setText("Connecting to the hub...");
        overlay.setVisibility(View.VISIBLE);
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, 12000);
        web.loadUrl(url());
    }

    private void showProblem(String text) {
        handler.removeCallbacks(timeout);
        msg.setText(text);
        overlay.setVisibility(View.VISIBLE);
    }

    private String url() { return prefs.getString("url", DEFAULT_URL); }

    private void askAddress() {
        final EditText in = new EditText(this);
        in.setText(url());
        new AlertDialog.Builder(this).setTitle("Hub address").setView(in)
            .setPositiveButton("Save", (d, w) -> { String u = in.getText().toString().trim(); if (!u.startsWith("http")) u = "http://" + u; prefs.edit().putString("url", u).apply(); load(); })
            .setNegativeButton("Cancel", null).show();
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
    @Override protected void onResume() { super.onResume(); web.onResume(); }
}
