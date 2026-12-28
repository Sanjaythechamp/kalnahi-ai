package ai.kalnahi.app;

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
