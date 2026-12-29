package ai.kalnahi.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// The phone's own copy of what is still to remind and ring, and everything it does about it.
// An alarm is { id, title, notifyAt, ringAt, left, tries, afterMs, againMs, seconds }, as the website sent it.
final class Calls {

    static final String NOTIFY = "ai.kalnahi.app.NOTIFY";
    static final String RING = "ai.kalnahi.app.RING";
    static final String MISS = "ai.kalnahi.app.MISS";
    static final String DECLINE = "ai.kalnahi.app.DECLINE";
    static final String SNOOZE = "ai.kalnahi.app.SNOOZE";
    static final String DONE = "ai.kalnahi.app.DONE";
    static final String TALK = "talk";
    static final String TITLE = "title";
    static final String TEST = "kn-test";
    // A channel keeps the sound it was first made with, so a new sound needs a new channel.
    private static final String REMINDERS = "reminders2";
    private static final String CALLS = "calls";
    private static final long SNOOZE_MS = 600000;
    private static final int REMINDER = 1;
    private static final int CALL = 2;

    private Calls() {}

    // ---- what is stored

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("kalnahi.calls", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context c, String key) {
        try {
            return new JSONArray(prefs(c).getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static void write(Context c, String key, JSONArray list) {
        prefs(c).edit().putString(key, list.toString()).apply();
    }

    private static JSONObject find(JSONArray list, String id) {
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && id.equals(a.optString("id"))) return a;
        }
        return null;
    }

    private static JSONArray without(JSONArray list, String id) {
        JSONArray rest = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && !id.equals(a.optString("id"))) rest.put(a);
        }
        return rest;
    }

    private static void record(Context c, String id, String result) {
        JSONArray out = read(c, "outcomes");
        try {
            out.put(new JSONObject().put("id", id).put("result", result).put("at", System.currentTimeMillis()));
        } catch (JSONException ignored) {}
        write(c, "outcomes", out);
    }

    // A short diary of what the phone did, shown in the app so a silent reminder can be explained.
    static void log(Context c, String line) {
        JSONArray old = read(c, "log"), kept = new JSONArray();
        for (int i = Math.max(0, old.length() - 39); i < old.length(); i++) kept.put(old.optString(i));
        kept.put(new SimpleDateFormat("d MMM HH:mm:ss", Locale.US).format(new Date()) + "  " + line);
        write(c, "log", kept);
    }

    // What decides whether a reminder and a call can reach the owner, for the check in Settings.
    static synchronized JSONObject status(Context c) throws JSONException {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        AlarmManager alarms = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PowerManager power = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        JSONArray list = read(c, "alarms");
        long next = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            long at = a == null ? 0 : a.optLong("notifyAt") > System.currentTimeMillis() ? a.optLong("notifyAt") : a.optLong("ringAt");
            if (at > 0 && (next == 0 || at < next)) next = at;
        }
        NotificationChannel calls = manager.getNotificationChannel(CALLS);
        return new JSONObject()
            .put("notifications", manager.areNotificationsEnabled())
            .put("callChannel", calls == null || calls.getImportance() >= NotificationManager.IMPORTANCE_HIGH)
            .put("exact", Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms())
            .put("fullScreen", Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())
            .put("battery", power.isIgnoringBatteryOptimizations(c.getPackageName()))
            .put("maker", Build.MANUFACTURER)
            .put("android", Build.VERSION.RELEASE)
            .put("alarms", list.length())
            .put("next", next)
            .put("log", read(c, "log"));
    }

    // A made-up reminder a few seconds away, to try the whole path with the app closed.
    static synchronized void test(Context c) throws JSONException {
        long now = System.currentTimeMillis();
        JSONArray list = without(read(c, "alarms"), TEST);
        JSONObject a = new JSONObject()
            .put("id", TEST).put("title", "Test call from kalNahi").put("notifyAt", now + 15000).put("ringAt", now + 30000)
            .put("left", 1).put("tries", 1).put("afterMs", 15000).put("againMs", 600000).put("seconds", 30);
        list.put(a);
        cancel(c, TEST);
        write(c, "alarms", list);
        schedule(c, a);
        log(c, "test set: reminder in 15 s, call in 30 s");
    }

    static synchronized JSONArray takeOutcomes(Context c) {
        JSONArray out = read(c, "outcomes");
        if (out.length() > 0) write(c, "outcomes", new JSONArray());
        return out;
    }

    // ---- alarms

    private static PendingIntent broadcast(Context c, String action, String id) {
        Intent intent = new Intent(c, AlarmReceiver.class).setAction(action).setData(Uri.parse("kalnahi://item/" + Uri.encode(id)));
        return PendingIntent.getBroadcast(c, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent open(Context c, String id, String talk) {
        Intent intent = new Intent(c, MainActivity.class)
            .setAction(talk == null ? "open" : "answer")
            .setData(Uri.parse("kalnahi://item/" + Uri.encode(id)))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (talk != null) intent.putExtra(TALK, talk);
        return PendingIntent.getActivity(c, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void at(Context c, String action, String id, long when, boolean wake) {
        AlarmManager alarms = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent run = broadcast(c, action, id);
        boolean exact = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
        try {
            // A call is set the way an alarm clock is, which is the one kind the phone never delays to save battery.
            if (exact && wake) alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(when, open(c, id, null)), run);
            else if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, run);
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, run);
        } catch (SecurityException e) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, run);
        }
    }

    private static void cancel(Context c, String id) {
        AlarmManager alarms = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        for (String action : new String[] { NOTIFY, RING, MISS }) alarms.cancel(broadcast(c, action, id));
    }

    private static void schedule(Context c, JSONObject a) {
        long now = System.currentTimeMillis();
        String id = a.optString("id");
        long notifyAt = a.optLong("notifyAt"), ringAt = a.optLong("ringAt");
        if (notifyAt > now) at(c, NOTIFY, id, notifyAt, false);
        if (a.optInt("left") > 0) at(c, RING, id, Math.max(ringAt, now + 2000), true);
    }

    static synchronized void replace(Context c, JSONArray list) {
        JSONArray old = read(c, "alarms");
        for (int i = 0; i < old.length(); i++) {
            JSONObject a = old.optJSONObject(i);
            if (a == null) continue;
            cancel(c, a.optString("id"));
            // The website no longer expects this one, so whatever the phone was showing for it goes too.
            if (find(list, a.optString("id")) == null && !TEST.equals(a.optString("id"))) clear(c, a.optString("id"));
        }
        // A test in progress is the phone's own and stays.
        JSONObject test = find(old, TEST);
        if (test != null && find(list, TEST) == null) list.put(test);
        write(c, "alarms", list);
        for (int i = 0; i < list.length(); i++) if (list.optJSONObject(i) != null) schedule(c, list.optJSONObject(i));
        log(c, "list from the app: " + list.length() + " to ring");
    }

    // After a restart the phone forgets its alarms, so they are set again from the stored list.
    static synchronized void again(Context c) {
        JSONArray list = read(c, "alarms");
        for (int i = 0; i < list.length(); i++) if (list.optJSONObject(i) != null) schedule(c, list.optJSONObject(i));
        log(c, "phone restarted or app updated: " + list.length() + " set again");
    }

    // ---- notifications

    static void channels(Context c) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        NotificationChannel reminders = new NotificationChannel(REMINDERS, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        reminders.setDescription("A task or event whose time has come.");
        reminders.setSound(
            Uri.parse("android.resource://" + c.getPackageName() + "/" + R.raw.reminder),
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        reminders.enableVibration(true);
        NotificationChannel calls = new NotificationChannel(CALLS, "kalNahi calls", NotificationManager.IMPORTANCE_HIGH);
        calls.setDescription("kalNahi rings when a reminder was not acted on.");
        calls.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        calls.enableVibration(true);
        calls.setVibrationPattern(new long[] { 0, 800, 600, 800, 600 });
        calls.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        calls.setBypassDnd(false);
        manager.deleteNotificationChannel("reminders");
        manager.createNotificationChannel(reminders);
        manager.createNotificationChannel(calls);
    }

    private static void clear(Context c, String id) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        manager.cancel(id, REMINDER);
        manager.cancel(id, CALL);
        CallActivity.close(id);
    }

    static synchronized void remind(Context c, String id) {
        JSONObject a = find(read(c, "alarms"), id);
        if (a == null || MainActivity.visible) {
            log(c, "reminder time: " + (a == null ? "not on the list any more" : "app is open, so the app shows it"));
            return;
        }
        channels(c);
        log(c, "reminder shown: " + a.optString("title"));
        Notification note = new Notification.Builder(c, REMINDERS)
            .setSmallIcon(R.drawable.ic_stat_k)
            .setColor(0xffff5a36)
            .setContentTitle(a.optString("title"))
            .setContentText("It is time. kalNahi will call you if this is still open.")
            .setCategory(Notification.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(open(c, id, null))
            .addAction(new Notification.Action.Builder(null, "Done", broadcast(c, DONE, id)).build())
            .addAction(new Notification.Action.Builder(null, "In 10 minutes", broadcast(c, SNOOZE, id)).build())
            .build();
        c.getSystemService(NotificationManager.class).notify(id, REMINDER, note);
    }

    static synchronized void ring(Context c, String id) {
        JSONArray list = read(c, "alarms");
        JSONObject a = find(list, id);
        if (a == null || a.optInt("left") <= 0 || MainActivity.visible) {
            log(c, "call time: " + (a == null ? "not on the list any more" : MainActivity.visible ? "app is open, so the app rings" : "no calls left"));
            return;
        }
        channels(c);
        log(c, "ringing: " + a.optString("title"));
        String title = a.optString("title");
        Intent screen = new Intent(c, CallActivity.class)
            .setData(Uri.parse("kalnahi://item/" + Uri.encode(id)))
            .putExtra(TALK, id)
            .putExtra(TITLE, title)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent full = PendingIntent.getActivity(c, 0, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long seconds = Math.max(10, a.optLong("seconds", 30));
        Notification note = new Notification.Builder(c, CALLS)
            .setSmallIcon(R.drawable.ic_stat_k)
            .setColor(0xffff5a36)
            .setContentTitle("kalNahi is calling")
            .setContentText(title)
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(seconds * 1000 + 5000)
            .setFullScreenIntent(full, true)
            .setContentIntent(full)
            .addAction(new Notification.Action.Builder(null, "Answer", open(c, id, id)).build())
            .addAction(new Notification.Action.Builder(null, "Decline", broadcast(c, DECLINE, id)).build())
            .addAction(new Notification.Action.Builder(null, "In 10 minutes", broadcast(c, SNOOZE, id)).build())
            .build();
        // Keeps ringing until it is answered, declined or given up on.
        note.flags |= Notification.FLAG_INSISTENT;
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        manager.cancel(id, REMINDER);
        manager.notify(id, CALL, note);
        try {
            a.put("ringing", true);
        } catch (JSONException ignored) {}
        write(c, "alarms", list);
        at(c, MISS, id, System.currentTimeMillis() + seconds * 1000, true);
    }

    // ---- what the owner, or nobody, did about it

    // The call was not taken: it counts as one call, and the next one comes after the wait if any are left.
    static synchronized void unanswered(Context c, String id, String result) {
        JSONArray list = read(c, "alarms");
        JSONObject a = find(list, id);
        if (a == null || !a.optBoolean("ringing")) return;
        cancel(c, id);
        clear(c, id);
        record(c, id, result);
        log(c, "call " + result);
        int left = a.optInt("left") - 1;
        try {
            a.put("ringing", false).put("left", left).put("notifyAt", 0).put("ringAt", System.currentTimeMillis() + a.optLong("againMs", 600000));
        } catch (JSONException ignored) {}
        if (left <= 0) list = without(list, id);
        write(c, "alarms", list);
        if (left > 0) schedule(c, a);
    }

    static synchronized void snooze(Context c, String id) {
        JSONArray list = read(c, "alarms");
        JSONObject a = find(list, id);
        if (a == null) return;
        cancel(c, id);
        clear(c, id);
        record(c, id, "snoozed");
        long from = System.currentTimeMillis() + SNOOZE_MS;
        try {
            a.put("ringing", false).put("left", a.optInt("tries", 3)).put("notifyAt", from).put("ringAt", from + a.optLong("afterMs", 60000));
        } catch (JSONException ignored) {}
        write(c, "alarms", list);
        schedule(c, a);
    }

    static synchronized void done(Context c, String id) {
        JSONArray list = read(c, "alarms");
        if (find(list, id) == null) return;
        cancel(c, id);
        clear(c, id);
        record(c, id, "done");
        write(c, "alarms", without(list, id));
    }

    // Answered: the website takes the conversation from here and records the call itself.
    static synchronized void answered(Context c, String id) {
        cancel(c, id);
        clear(c, id);
        write(c, "alarms", without(read(c, "alarms"), id));
    }
}
