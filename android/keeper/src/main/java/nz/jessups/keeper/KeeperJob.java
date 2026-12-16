package nz.jessups.keeper;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Intent;
import android.os.Build;

/** A repeating Android job (kept by the system across restarts): the backup way of waking the keeper. */
public class KeeperJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        TickReceiver.arm(this);
        try {
            Intent s = new Intent(this, KeeperService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
        } catch (Exception ignored) { }
        return false;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
