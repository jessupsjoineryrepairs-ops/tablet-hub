package nz.jessups.hub;

import android.app.Notification;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Sends new message and call notifications from this phone to the hub, which shows who they're from on the wall.
 *  Android only lets this run after the owner allows it (Settings → Notification access → Home). Only the sender, the app
 *  and the message text are sent, to the hub's own address (home, then the away address). Nothing else on the phone is read. */
public class NoticeListener extends NotificationListenerService {
    // Message apps whose notifications aren't always marked as messages.
    private static final Set<String> CHAT_APPS = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging", "com.android.mms", "com.oplus.message", "com.coloros.mms", "com.samsung.android.messaging",
        "com.whatsapp", "com.whatsapp.w4b", "com.facebook.orca", "com.facebook.mlite", "org.telegram.messenger", "org.thoughtcrime.securesms",
        "com.instagram.android", "com.viber.voip", "com.discord", "com.snapchat.android"));
    private static final Set<String> CALL_APPS = new HashSet<>(Arrays.asList(
        "com.google.android.dialer", "com.android.incallui", "com.android.dialer", "com.oplus.incallui", "com.coloros.incallui", "com.android.server.telecom"));

    private String lastSent = "";
    private long lastAt = 0;

    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || getPackageName().equals(sbn.getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            String pkg = sbn.getPackageName();
            boolean call = Notification.CATEGORY_CALL.equals(n.category) || CALL_APPS.contains(pkg);
            boolean msg = Notification.CATEGORY_MESSAGE.equals(n.category) || CHAT_APPS.contains(pkg);
            if (!call && !msg) return;
            if (sbn.isOngoing() && !call) return; // e.g. "sending…" or a backup running
            Bundle x = n.extras;
            if (x == null) return;
            String from = str(x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE));
            if (from.isEmpty()) from = str(x.getCharSequence(Notification.EXTRA_TITLE));
            String text = str(x.getCharSequence(Notification.EXTRA_TEXT));
            if (from.isEmpty()) return;
            String sig = pkg + "|" + from + "|" + text;
            long now = System.currentTimeMillis();
            if (sig.equals(lastSent) && now - lastAt < 30000) return; // apps repost the same notification when it updates
            lastSent = sig; lastAt = now;
            JSONObject j = new JSONObject();
            j.put("kind", call ? "call" : "message");
            j.put("from", from);
            j.put("app", label(pkg));
            j.put("text", call ? "" : text);
            final byte[] body = j.toString().getBytes(StandardCharsets.UTF_8);
            SharedPreferences prefs = getSharedPreferences("hub", MODE_PRIVATE);
            final String home = prefs.getString("url", MainActivity.DEFAULT_URL), away = prefs.getString("away", "");
            new Thread(() -> { if (!post(home, body) && !away.isEmpty()) post(away, body); }, "hub-notice").start();
        } catch (Exception ignored) { }
    }

    private static String str(CharSequence c) { return c == null ? "" : c.toString().trim(); }

    private String label(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return String.valueOf(pm.getApplicationLabel(ai));
        } catch (Exception e) { return ""; }
    }

    private static boolean post(String base, byte[] body) {
        if (base == null || base.isEmpty()) return false;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base.replaceAll("/+$", "") + "/api/phone/notice").openConnection();
            c.setConnectTimeout(4000); c.setReadTimeout(6000);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(body); }
            return c.getResponseCode() == 200;
        } catch (Exception e) { return false; }
        finally { if (c != null) c.disconnect(); }
    }
}
