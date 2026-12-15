package nz.jessups.keeper;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** One screen: shows whether the keeper is set up, with a button for each missing permission. */
public class MainActivity extends Activity {
    TextView info;
    LinearLayout box;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(40, 40, 40, 40);
        info = new TextView(this); info.setTextSize(20);
        box.addView(info);
        setContentView(box);
        Intent s = new Intent(this, KeeperService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission("com.termux.permission.RUN_COMMAND") != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{"com.termux.permission.RUN_COMMAND"}, 1);
    }

    @Override protected void onResume() { super.onResume(); refresh(); }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { refresh(); }

    Button button(String text, View.OnClickListener l) {
        Button x = new Button(this); x.setText(text); x.setOnClickListener(l); box.addView(x); return x;
    }

    void refresh() {
        while (box.getChildCount() > 1) box.removeViewAt(1);
        boolean termux = true;
        try { getPackageManager().getPackageInfo("com.termux", 0); } catch (Exception e) { termux = false; }
        boolean run = Build.VERSION.SDK_INT < 23 || checkSelfPermission("com.termux.permission.RUN_COMMAND") == PackageManager.PERMISSION_GRANTED;
        boolean bat = Build.VERSION.SDK_INT < 23 || ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        info.setText("Hub Keeper\n\nIt checks the hub every 20 seconds and starts it again if Android stopped it. From a phone or Mac, open http://<tablet address>:8090 to restart the hub.\n\n"
            + (termux ? "Termux: found" : "Termux: NOT installed") + "\nRun commands in Termux: " + (run ? "allowed" : "NOT allowed yet")
            + "\nRuns in the background: " + (bat ? "yes" : "not yet") + "\n");
        if (!run) button("Allow running commands in Termux", v -> requestPermissions(new String[]{"com.termux.permission.RUN_COMMAND"}, 1));
        if (!bat) button("Let it run in the background", v -> startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        button("Restart the hub now", v -> { new Thread(() -> KeeperService.restartHub(getApplicationContext(), "button")).start(); });
    }
}
