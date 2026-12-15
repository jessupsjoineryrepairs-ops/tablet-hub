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
import android.widget.EditText;

/** Full-screen window onto the Home hub. No browser bars, works over plain http. */
public class MainActivity extends Activity {
    private static final String DEFAULT_URL = "http://192.168.4.79:8080";
    private WebView web;
    private SharedPreferences prefs;
    private PermissionRequest pendingMic;
    private boolean askedAddress;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("hub", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0f1115"));
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { v.loadData("<body style='background:#0f1115;color:#fff;font:20px sans-serif;padding:32px'><h2>Can't reach the hub</h2><p>Check the phone is on your home Wi-Fi.</p><p><a style='color:#6cc4f7' href='" + url() + "'>Try again</a></p><p style='opacity:.6'>Still no luck? Close the app and open it again to change the address.</p></body>", "text/html", "utf-8"); if (!askedAddress) { askedAddress = true; askAddress(); } }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest r) {
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingMic = r; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
                } else r.grant(r.getResources());
            }
        });
        web.loadUrl(url());
    }

    private String url() { return prefs.getString("url", DEFAULT_URL); }

    private void askAddress() {
        final EditText in = new EditText(this);
        in.setText(url());
        new AlertDialog.Builder(this).setTitle("Hub address").setView(in)
            .setPositiveButton("Save", (d, w) -> { String u = in.getText().toString().trim(); if (!u.startsWith("http")) u = "http://" + u; prefs.edit().putString("url", u).apply(); web.loadUrl(u); })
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
