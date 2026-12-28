package ai.kalnahi.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// What the website can ask of the phone.
@CapacitorPlugin(name = "CallAlarm")
public class CallAlarmPlugin extends Plugin {

    // The full list of reminders and calls still to come. It replaces the list the phone had.
    @PluginMethod
    public void sync(PluginCall call) {
        JSArray alarms = call.getArray("alarms", new JSArray());
        Calls.replace(getContext(), alarms);
        call.resolve();
    }

    // What the phone did while the app was closed. Each outcome is handed over once.
    @PluginMethod
    public void outcomes(PluginCall call) {
        JSObject out = new JSObject();
        out.put("outcomes", Calls.takeOutcomes(getContext()));
        call.resolve(out);
    }

    // Whether reminders and calls can reach the owner on this phone, and what the phone did lately.
    @PluginMethod
    public void status(PluginCall call) {
        try {
            call.resolve(JSObject.fromJSONObject(Calls.status(getContext())));
        } catch (Exception e) {
            call.reject("Could not read the phone's settings.");
        }
    }

    // A test reminder in 15 seconds and a test call in 30.
    @PluginMethod
    public void test(PluginCall call) {
        try {
            Calls.test(getContext());
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not set the test.");
        }
    }

    // Opens the phone's own settings page for one of the things the check lists.
    @PluginMethod
    public void open(PluginCall call) {
        String what = call.getString("what", "");
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent intent;
        if ("notifications".equals(what)) intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(
            Settings.EXTRA_APP_PACKAGE,
            getContext().getPackageName()
        );
        else if ("battery".equals(what)) intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app);
        else if ("fullScreen".equals(what) && Build.VERSION.SDK_INT >= 34) intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app);
        else if ("exact".equals(what) && Build.VERSION.SDK_INT >= 31) intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app);
        else intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        try {
            getActivity().startActivity(intent);
        } catch (Exception e) {
            // Some phones lack one of these pages; the app's own page always exists.
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
        }
        call.resolve();
    }

    // The conversation is over, so the app goes back behind the lock screen.
    @PluginMethod
    public void callEnded(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> activity.overLock(false));
        }
        call.resolve();
    }
}
