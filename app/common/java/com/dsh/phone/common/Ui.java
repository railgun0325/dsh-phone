package com.dsh.phone.common;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shared phone chrome. All measurements except text are in dp. */
public final class Ui {
    private Ui() {}

    static boolean dark(Context ctx) {
        return (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
    }

    static int background(Context ctx) { return dark(ctx) ? 0xff12151c : 0xfff3f6fb; }
    static int surface(Context ctx) { return dark(ctx) ? 0xff1e2330 : Color.WHITE; }
    static int ink(Context ctx) { return dark(ctx) ? 0xfff4f7ff : 0xff17243c; }
    static int muted(Context ctx) { return dark(ctx) ? 0xffb6c0d2 : 0xff556580; }
    static int accent(Context ctx) { return dark(ctx) ? 0xffa3c2ff : 0xff285bc9; }
    static int soft(Context ctx) { return dark(ctx) ? 0xff2a3855 : 0xffe9f0ff; }
    static int error(Context ctx) { return dark(ctx) ? 0xffffb1aa : 0xffac2d27; }

    static void mount(Activity activity, View outer) {
        Window window = activity.getWindow();
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        outer.setBackgroundColor(background(activity));
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            outer.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                // The WebView receives an already-sized box. Propagating the same IME
                // inset into it also would shrink the conversation twice.
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            window.setStatusBarColor(background(activity));
            window.setNavigationBarColor(Build.VERSION.SDK_INT < 26 ? Color.BLACK : background(activity));
        }
        if (!dark(activity)) {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            window.getDecorView().setSystemUiVisibility(flags);
        }
        activity.setContentView(outer);
    }

    static GradientDrawable rounded(Context ctx, int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(ctx, radius));
        return shape;
    }

    static LinearLayout vbox(Context ctx, int padding) {
        LinearLayout v = new LinearLayout(ctx);
        v.setOrientation(LinearLayout.VERTICAL);
        int p = dp(ctx, padding);
        v.setPadding(p, p, p, p);
        return v;
    }

    public static LinearLayout row(Context ctx) {
        LinearLayout row = new LinearLayout(ctx);
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }

    public static LinearLayout.LayoutParams weight() {
        return new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
    }

    public static TextView text(Context ctx, String value, float sp, boolean bold) {
        TextView t = new TextView(ctx);
        t.setText(value);
        t.setTextSize(sp);
        t.setTextColor(ink(ctx));
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    static EditText keyField(Context ctx, String hint) {
        EditText e = new EditText(ctx);
        e.setHint(hint);
        e.setTextSize(15);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        int ime = EditorInfo.IME_ACTION_DONE;
        if (Build.VERSION.SDK_INT >= 26) {
            ime |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
            e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        }
        e.setImeOptions(ime);
        e.setSaveEnabled(false);
        e.setTextColor(ink(ctx));
        e.setHintTextColor(muted(ctx));
        e.setBackground(rounded(ctx, background(ctx), 12));
        e.setPadding(dp(ctx, 14), dp(ctx, 10), dp(ctx, 14), dp(ctx, 10));
        e.setMinHeight(dp(ctx, 50));
        return e;
    }

    public static Button button(Context ctx, String label, boolean primary) {
        Button b = new Button(ctx);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(primary ? 16 : 14);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setMinHeight(dp(ctx, 48));
        b.setPadding(dp(ctx, 10), dp(ctx, 8), dp(ctx, 10), dp(ctx, 8));
        b.setStateListAnimator(null);
        b.setBackgroundTintList(null);
        b.setTextColor(primary ? Color.WHITE : accent(ctx));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x3383a5f6),
            rounded(ctx, primary ? 0xff285bc9 : soft(ctx), 12), null));
        return b;
    }

    static int dp(Context ctx, float v) {
        return (int) (v * ctx.getResources().getDisplayMetrics().density + 0.5f);
    }
}
