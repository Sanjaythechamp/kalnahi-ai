package ai.kalnahi.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

// The whole app is the hosted website. This shell adds the reminders and the call that reach the owner
// while kalNahi is closed or the phone is locked.
public class MainActivity extends BridgeActivity {

    // While the app is on screen the website reminds and rings by itself, so the phone stays quiet.
    static volatile boolean visible;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        Calls.channels(this);
        if (
            Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
        answer(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        answer(intent);
    }

    // Answered from the lock screen or the notification: open the conversation about that task, over the lock.
    private void answer(Intent intent) {
        String id = intent == null ? null : intent.getStringExtra(Calls.TALK);
        if (id == null) return;
        intent.removeExtra(Calls.TALK);
        Calls.answered(this, id);
        overLock(true);
        if (bridge != null && bridge.getWebView() != null) bridge
            .getWebView()
            .loadUrl(getString(R.string.app_url) + "/?talk=" + android.net.Uri.encode(id));
    }

    void overLock(boolean on) {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(on);
            setTurnScreenOn(on);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        visible = true;
    }

    @Override
    public void onStop() {
        visible = false;
        super.onStop();
    }
}
