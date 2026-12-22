package nz.jessups.hub;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/** Home-screen widget with up to four hub scenes (picked in the hub: Settings → Phone). One tap runs a scene; tapping the
 *  title reloads the list. Talks to the hub's home address first, then the away (Tailscale) address. */
public class SceneWidget extends AppWidgetProvider {
    static final String RUN = "nz.jessups.hub.RUN_SCENE", REFRESH = "nz.jessups.hub.REFRESH_SCENES";
    private static final int[] SLOTS = { R.id.w_s0, R.id.w_s1, R.id.w_s2, R.id.w_s3 };

    @Override public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) { refresh(ctx, goAsync()); }

    @Override public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        String a = intent.getAction();
        if (REFRESH.equals(a)) { refresh(ctx, goAsync()); return; }
        if (!RUN.equals(a)) return;
        final String id = intent.getStringExtra("id"), name = intent.getStringExtra("name");
        final PendingResult done = goAsync();
        final Context app = ctx.getApplicationContext();
        new Thread(() -> {
            String said;
            try {
                String r = call(app, "POST", "/api/scenes/" + URLEncoder.encode(id, "UTF-8") + "/run", "{}");
                JSONObject j = r == null ? null : new JSONObject(r);
                if (j == null) said = "Couldn't reach the hub";
                else if (j.optBoolean("locked")) said = name + " needs the hub's PIN: run it on the hub";
                else if (!j.optBoolean("ok")) said = j.optString("error", "That didn't work");
                else said = name + " ✓";
            } catch (Exception e) { said = "Couldn't reach the hub"; }
            final String msg = said;
            new Handler(Looper.getMainLooper()).post(() -> { Toast.makeText(app, msg, Toast.LENGTH_SHORT).show(); done.finish(); });
        }, "scene-run").start();
    }

    /** Reloads the scene names from the hub and redraws every copy of the widget. */
    static void refresh(Context ctx, final PendingResult done) {
        final Context app = ctx.getApplicationContext();
        new Thread(() -> {
            JSONArray scenes = null;
            try { String r = call(app, "GET", "/api/phone/widget", null); if (r != null) scenes = new JSONObject(r).optJSONArray("scenes"); } catch (Exception ignored) { }
            AppWidgetManager mgr = AppWidgetManager.getInstance(app);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(app, SceneWidget.class));
            RemoteViews v = new RemoteViews(app.getPackageName(), R.layout.widget_scenes);
            v.setTextViewText(R.id.w_title, scenes == null ? "Can't reach the hub  ↻" : "Home scenes  ↻");
            Intent ri = new Intent(app, SceneWidget.class).setAction(REFRESH);
            v.setOnClickPendingIntent(R.id.w_title, PendingIntent.getBroadcast(app, 100, ri, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            for (int i = 0; i < SLOTS.length; i++) {
                JSONObject s = scenes == null ? null : scenes.optJSONObject(i);
                if (s == null) { v.setViewVisibility(SLOTS[i], i == 0 && scenes != null ? View.VISIBLE : View.INVISIBLE); v.setTextViewText(SLOTS[i], scenes != null && i == 0 ? "No scenes yet" : ""); continue; }
                v.setViewVisibility(SLOTS[i], View.VISIBLE);
                v.setTextViewText(SLOTS[i], s.optString("name"));
                Intent run = new Intent(app, SceneWidget.class).setAction(RUN).putExtra("id", s.optString("id")).putExtra("name", s.optString("name"));
                v.setOnClickPendingIntent(SLOTS[i], PendingIntent.getBroadcast(app, i, run, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            }
            mgr.updateAppWidget(ids, v);
            if (done != null) done.finish();
        }, "scene-refresh").start();
    }

    /** Asks the hub (home address, then away). Returns the reply's body, or null if neither answered. */
    static String call(Context ctx, String method, String path, String body) {
        SharedPreferences prefs = ctx.getSharedPreferences("hub", Context.MODE_PRIVATE);
        String[] bases = { prefs.getString("url", MainActivity.DEFAULT_URL), prefs.getString("away", "") };
        for (String base : bases) {
            if (base == null || base.isEmpty()) continue;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(base.replaceAll("/+$", "") + path).openConnection();
                c.setConnectTimeout(4000); c.setReadTimeout(15000);
                c.setRequestMethod(method);
                if (body != null) {
                    c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json");
                    try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
                }
                int code = c.getResponseCode();
                InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (in != null) { byte[] b = new byte[4096]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); in.close(); }
                return out.toString("UTF-8");
            } catch (Exception e) { /* try the next address */ }
            finally { if (c != null) c.disconnect(); }
        }
        return null;
    }
}
