package nz.jessups.keeper;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Keeps the hub (which runs inside Termux) alive from outside Termux: checks it every 20 seconds, starts it again when it stops
 *  answering, and listens on port 8090 so a phone or Mac can ask for a restart even when the hub itself is down. */
public class KeeperService extends Service {
    static volatile String lastMsg = "starting";
    static volatile long lastOk = 0, lastRestart = 0;
    private static boolean started = false;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("keeper", "Hub Keeper", NotificationManager.IMPORTANCE_MIN));
            b = new Notification.Builder(this, "keeper");
        } else b = new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.ic_popup_sync).setContentTitle("Hub Keeper").setContentText("Keeping the hub running");
        startForeground(1, b.build());
        TickReceiver.arm(this);
        try {
            android.app.job.JobScheduler js = (android.app.job.JobScheduler) getSystemService(JOB_SCHEDULER_SERVICE);
            js.schedule(new android.app.job.JobInfo.Builder(1, new android.content.ComponentName(this, KeeperJob.class)).setPeriodic(15 * 60 * 1000L).setPersisted(true).build());
        } catch (Exception ignored) { }
        synchronized (KeeperService.class) {
            if (!started) {
                started = true;
                new Thread(this::watch, "keeper-watch").start();
                new Thread(this::serve, "keeper-http").start();
            }
        }
        return START_STICKY;
    }

    private boolean probe() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:8080/health").openConnection();
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            int code = c.getResponseCode(); c.disconnect();
            return code == 200;
        } catch (Exception e) { return false; }
    }

    private void watch() {
        int fails = 0;
        while (true) {
            if (probe()) { fails = 0; lastOk = System.currentTimeMillis(); lastMsg = "hub is running"; }
            else {
                fails++;
                lastMsg = "hub not answering (" + fails + ")";
                // About a minute of silence, and not more than one attempt every two minutes.
                if (fails >= 3 && System.currentTimeMillis() - lastRestart > 120000) restartHub(this, "hub not answering");
            }
            try { Thread.sleep(20000); } catch (InterruptedException e) { return; }
        }
    }

    /** Starts the hub's start script inside Termux. Running it when the hub is already supervised does nothing (the script guards itself). */
    static String restartHub(android.content.Context ctx, String why) {
        lastRestart = System.currentTimeMillis();
        try {
            Intent i = new Intent("com.termux.RUN_COMMAND");
            i.setClassName("com.termux", "com.termux.app.RunCommandService");
            i.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash");
            i.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[]{"/data/data/com.termux/files/home/tablet-hub/start.sh"});
            i.putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home/tablet-hub");
            i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
            lastMsg = "asked Termux to start the hub (" + why + ")";
        } catch (Exception e) {
            // Not allowed to run commands in Termux: open Termux instead (it starts the hub when it opens).
            try {
                Intent l = ctx.getPackageManager().getLaunchIntentForPackage("com.termux");
                if (l == null) { lastMsg = "Termux is not installed"; return lastMsg; }
                l.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(l);
                lastMsg = "opened Termux (" + why + ")";
            } catch (Exception e2) { lastMsg = "could not start the hub: " + e.getMessage(); }
        }
        return lastMsg;
    }

    static String status(KeeperService s) {
        long now = System.currentTimeMillis();
        return "{\"v\":2,\"ok\":" + (now - lastOk < 70000) + ",\"message\":\"" + lastMsg.replace("\"", "'") + "\",\"lastOkSecondsAgo\":" + (lastOk == 0 ? -1 : (now - lastOk) / 1000)
            + ",\"lastRestartSecondsAgo\":" + (lastRestart == 0 ? -1 : (now - lastRestart) / 1000) + "}";
    }

    private void serve() {
        try (ServerSocket ss = new ServerSocket(8090)) {
            while (true) {
                try (Socket sock = ss.accept()) {
                    sock.setSoTimeout(3000);
                    InputStream in = sock.getInputStream();
                    byte[] buf = new byte[2048]; int n = in.read(buf);
                    String req = n > 0 ? new String(buf, 0, n, StandardCharsets.ISO_8859_1) : "";
                    String path = req.startsWith("GET ") || req.startsWith("POST ") || req.startsWith("OPTIONS ") ? req.split(" ")[1] : "/";
                    String body, type = "application/json";
                    if (path.startsWith("/restart")) { restartHub(this, "asked from the network"); body = status(this); }
                    else if (path.startsWith("/status")) body = status(this);
                    else {
                        type = "text/html";
                        body = "<meta name=viewport content='width=device-width'><body style='font:20px sans-serif;padding:24px'><h2>Hub Keeper</h2><p id=s>" + lastMsg
                            + "</p><button style='font:20px sans-serif;padding:14px 24px' onclick=\"fetch('/restart').then(()=>document.getElementById('s').textContent='Asked the tablet to restart the hub. Wait a minute.')\">Restart hub</button>";
                    }
                    byte[] out = body.getBytes(StandardCharsets.UTF_8);
                    OutputStream os = sock.getOutputStream();
                    os.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\nContent-Length: " + out.length + "\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
                    os.write(out); os.flush();
                } catch (Exception ignored) { }
            }
        } catch (Exception e) { lastMsg = "cannot listen on 8090: " + e.getMessage(); }
    }
}
