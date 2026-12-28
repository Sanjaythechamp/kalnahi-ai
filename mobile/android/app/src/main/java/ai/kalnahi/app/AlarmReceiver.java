package ai.kalnahi.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

// Woken by the phone's alarm clock at a reminder or call time, and by the buttons on a notification.
public class AlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            Calls.again(context);
            return;
        }
        Uri data = intent.getData();
        String id = data == null ? null : data.getLastPathSegment();
        if (id == null) return;
        switch (action) {
            case Calls.NOTIFY:
                Calls.remind(context, id);
                break;
            case Calls.RING:
                Calls.ring(context, id);
                break;
            case Calls.MISS:
                Calls.unanswered(context, id, "missed");
                break;
            case Calls.DECLINE:
                Calls.unanswered(context, id, "declined");
                break;
            case Calls.SNOOZE:
                Calls.snooze(context, id);
                break;
            case Calls.DONE:
                Calls.done(context, id);
                break;
            default:
                break;
        }
    }
}
