package ai.kalnahi.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.lang.ref.WeakReference;

// The incoming-call screen, shown over the lock screen. The ringing itself belongs to the notification, so
// the call still rings if the phone shows that instead of this screen.
public class CallActivity extends Activity {

    private static WeakReference<CallActivity> showing = new WeakReference<>(null);
    private String id;

    // The call was answered, declined or given up on somewhere else.
    static void close(String id) {
        CallActivity screen = showing.get();
        if (screen != null && id.equals(screen.id)) screen.runOnUiThread(screen::finish);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        id = getIntent().getStringExtra(Calls.TALK);
        if (id == null) {
            finish();
            return;
        }
        showing = new WeakReference<>(this);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setBackgroundColor(0xff11131a);
        page.setFitsSystemWindows(true);
        int pad = dp(28);
        page.setPadding(pad, pad, pad, pad);

        TextView brand = text("kalNahi", 44, 0xffeaf3f7, true);
        TextView calling = text("is calling about", 18, 0xffaab6c4, false);
        TextView title = text(getIntent().getStringExtra(Calls.TITLE), 26, 0xffffffff, true);
        title.setMaxLines(4);

        View gap = new View(this);
        page.addView(space(), new LinearLayout.LayoutParams(1, 0, 1));
        page.addView(brand);
        page.addView(calling, margin(8));
        page.addView(title, margin(20));
        page.addView(gap, new LinearLayout.LayoutParams(1, 0, 2));
        page.addView(button("Answer", 0xff2fbf71, 0xff0b1a10, v -> answer()), wide(0));
        page.addView(button("Remind me in 10 minutes", 0xff2a3040, 0xffeaf3f7, v -> act(Calls.SNOOZE)), wide(14));
        page.addView(button("Decline", 0xffff5a36, 0xff11131a, v -> act(Calls.DECLINE)), wide(14));
        setContentView(page);
    }

    private void answer() {
        startActivity(
            new Intent(this, MainActivity.class)
                .setAction("answer")
                .putExtra(Calls.TALK, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
        );
        finish();
    }

    private void act(String action) {
        sendBroadcast(new Intent(this, AlarmReceiver.class).setAction(action).setData(getIntent().getData()));
        finish();
    }

    @Override
    protected void onDestroy() {
        if (showing.get() == this) showing = new WeakReference<>(null);
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private View space() {
        return new View(this);
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value == null ? "" : value);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private Button button(String label, int fill, int ink, View.OnClickListener tap) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(18);
        button.setTextColor(ink);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(18));
        button.setBackground(shape);
        button.setMinHeight(dp(58));
        button.setOnClickListener(tap);
        return button;
    }

    private LinearLayout.LayoutParams margin(int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(top);
        return params;
    }

    private LinearLayout.LayoutParams wide(int top) {
        return margin(top);
    }
}
