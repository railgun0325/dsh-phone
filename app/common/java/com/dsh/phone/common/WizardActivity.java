package com.dsh.phone.common;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import static com.dsh.phone.common.Ui.dp;

/** The deployment and maintenance page remains underneath WebActivity. */
public abstract class WizardActivity extends Activity {
    private static final String KEY_DEPLOYED = "deployed";
    private static final String LEGACY_KEY = "api_key";

    protected TextView statusView;
    protected TextView logView;
    protected EditText keyInput;
    protected Button deployBtn;
    private Button open, check, update, rollback, showLog;
    private ProgressBar progress;
    private LinearLayout maintenance;
    private final StringBuilder logBuf = new StringBuilder();
    private boolean expanded;
    private volatile boolean deploying;

    protected abstract String modeLabel();
    protected abstract Class<?> shellActivityClass();
    protected abstract void doDeploy(String apiKey) throws Exception;
    protected abstract void resumeDsh() throws Exception;
    protected abstract void rollbackCore() throws Exception;

    /** Maintenance always runs off the main thread. */
    protected void addServiceButtons(LinearLayout body) {}
    protected abstract String checkCoreUpdate() throws Exception;
    protected abstract void updateCore() throws Exception;
    protected boolean requiresApiKey() { return !isDeployed(); }

    private String bundledVersion() {
        try {
            String version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            return version == null ? "" : version;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    protected boolean isDeployed() {
        return "1".equals(prefs().getString(KEY_DEPLOYED, null));
    }

    protected SharedPreferences prefs() {
        return getSharedPreferences("dsh_phone", MODE_PRIVATE);
    }

    protected void openShell() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            Intent i = new Intent(this, shellActivityClass());
            i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        });
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout body = Ui.vbox(this, 20);
        // Keep the form readable on a landscape display and let the whole page
        // scroll when either the keyboard or a large system font needs the room.
        FrameLayout centered = new FrameLayout(this) {
            @Override protected void onMeasure(int w, int h) {
                int width = Math.min(MeasureSpec.getSize(w), dp(getContext(), 620));
                super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), h);
            }
        };
        centered.addView(body);
        scroll.addView(centered, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL));

        LinearLayout brand = Ui.row(this);
        ImageView icon = new ImageView(this);
        icon.setImageResource(getApplicationInfo().icon);
        brand.addView(icon, dp(this, 56), dp(this, 56));
        LinearLayout identity = Ui.vbox(this, 0);
        identity.addView(Ui.text(this, "DSH Phone", 25, true));
        String version = bundledVersion();
        identity.addView(hint(modeLabel() + (version.isEmpty() ? "" : "   ·   v" + version)));
        brand.addView(identity, Ui.weight());
        body.addView(brand, lp(6));

        LinearLayout summary = Ui.row(this);
        progress = new ProgressBar(this);
        progress.setIndeterminateTintList(ColorStateList.valueOf(Ui.accent(this)));
        summary.addView(progress, dp(this, 20), dp(this, 20));
        statusView = Ui.text(this, isDeployed() ? "已部署" : "首次使用", 15, true);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        statusView.setTextColor(Ui.accent(this));
        summary.addView(statusView, Ui.weight());
        body.addView(summary, lp(20));

        open = Ui.button(this, "打开 DSH", true);
        open.setOnClickListener(v -> launch());
        body.addView(open, lp(12));

        maintenance = card(body);
        maintenance.addView(Ui.text(this, "DSH 核心", 16, true));
        maintenance.addView(hint("更新会重启本机服务，请先结束进行中的任务。"), lp(6));
        LinearLayout actions = Ui.row(this);
        check = Ui.button(this, "检查更新", false);
        check.setOnClickListener(v -> runTask("检查更新", false, this::checkCoreUpdate));
        update = Ui.button(this, "更新核心", false);
        update.setOnClickListener(v -> new AlertDialog.Builder(this)
            .setTitle("更新 DSH 核心？")
            .setMessage("本机服务将重启，正在运行的任务可能中断。")
            .setNegativeButton("取消", null)
            .setPositiveButton("更新", (dialog, which) -> runTask("更新核心", false, () -> {
                updateCore();
                return "更新完成，可打开 DSH";
            })).show());
        actions.addView(check, Ui.weight());
        actions.addView(new View(this), dp(this, 10), 1);
        actions.addView(update, Ui.weight());
        maintenance.addView(actions, lp(12));
        rollback = Ui.button(this, "回退到上一版", false);
        rollback.setOnClickListener(v -> new AlertDialog.Builder(this)
            .setTitle("回退到上一版？")
            .setMessage("保留会话和密钥，重启本机服务。请先结束正在运行的任务。")
            .setNegativeButton("取消", null)
            .setPositiveButton("回退", (dialog, which) -> runTask("回退核心", false, () -> {
                rollbackCore();
                prefs().edit().remove("client-version").apply();
                return "已回退，可打开 DSH";
            })).show());
        maintenance.addView(rollback, lp(8));

        LinearLayout setup = card(body);
        setup.addView(Ui.text(this, "DeepSeek API Key", 16, true));
        keyInput = Ui.keyField(this, "粘贴 sk- 开头的密钥");
        // Migrate an older installation once. New deployments keep the key in
        // Termux only. Never put its value in saved state, logs or Intents.
        String saved = prefs().getString(LEGACY_KEY, "");
        if (validKey(saved)) keyInput.setText(saved);
        setup.addView(keyInput, lp(12));
        setup.addView(hint("密钥保存在手机的 Termux 中。调用模型时会发送给 API 服务。"), lp(8));
        deployBtn = Ui.button(this, "一键部署", !isDeployed());
        deployBtn.setOnClickListener(v -> deploy());
        setup.addView(deployBtn, lp(14));

        addServiceButtons(body);
        LinearLayout records = card(body);
        LinearLayout heading = Ui.row(this);
        heading.addView(Ui.text(this, "运行记录", 16, true), Ui.weight());
        showLog = Ui.button(this, "展开全部", false);
        showLog.setOnClickListener(v -> {
            expanded = !expanded;
            renderLog();
        });
        heading.addView(showLog);
        records.addView(heading);
        logView = Ui.text(this, "开始后可在这里查看进度。", 13, false);
        logView.setTypeface(Typeface.MONOSPACE);
        logView.setTextColor(Ui.muted(this));
        logView.setTextIsSelectable(true);
        records.addView(logView, lp(10));
        showLog.setVisibility(View.GONE);

        Ui.mount(this, scroll);
        setBusy(false);
        // The previous Web client may not have a sidebar entry for management.
        // Keep the wizard accessible until the bundled client has been deployed.
        if (isDeployed() && !version.equals(prefs().getString("client-version", null))) {
            setStatus("请点「重新部署」更新手机工具和界面，密钥可留空。");
        } else if (state == null && isDeployed() && !getIntent().getBooleanExtra("manage", false)) {
            launch();
        }
    }

    protected TextView hint(String label) {
        TextView t = Ui.text(this, label, 13, false);
        t.setTextColor(Ui.muted(this));
        t.setLineSpacing(dp(this, 2), 1);
        return t;
    }

    private LinearLayout card(LinearLayout body) {
        LinearLayout card = Ui.vbox(this, 16);
        card.setBackground(Ui.rounded(this, Ui.surface(this), 18));
        body.addView(card, lp(16));
        return card;
    }

    protected LinearLayout.LayoutParams lp(int gap) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(this, gap);
        return p;
    }

    private static String redact(String msg) {
        return msg.replaceAll("sk-[A-Za-z0-9_-]{6,}", "sk-••••")
            .replaceAll("(?i)((?:[?&]token|DSH_LOGIN|DSH_BRIDGE_TOKEN|x-dsh-token)[=:]\\s*)[^\\s&]+", "$1••••");
    }

    protected void setStatus(String label) {
        runOnUiThread(() -> statusView.setText(redact(label)));
    }

    protected void log(String msg) {
        String line = redact(msg) + "\n";
        runOnUiThread(() -> {
            logBuf.append(line);
            if (logBuf.length() > 60000) logBuf.delete(0, logBuf.length() - 60000);
            renderLog();
        });
    }

    private void renderLog() {
        int from = logBuf.length() - 1;
        for (int i = 0; i < 6 && from >= 0; i++) from = logBuf.lastIndexOf("\n", from - 1);
        from = Math.max(from + 1, logBuf.length() - 640);
        logView.setText(logBuf.substring(expanded ? 0 : from));
        showLog.setVisibility(from > 0 ? View.VISIBLE : View.GONE);
        showLog.setText(expanded ? "收起" : "展开全部");
    }

    protected boolean isDeploying() { return deploying; }

    private void setBusy(boolean busy) {
        deploying = busy;
        progress.setVisibility(busy ? View.VISIBLE : View.GONE);
        statusView.setPadding(busy ? dp(this, 10) : 0, 0, 0, 0);
        statusView.setTextColor(Ui.accent(this));
        open.setVisibility(isDeployed() ? View.VISIBLE : View.GONE);
        maintenance.setVisibility(isDeployed() ? View.VISIBLE : View.GONE);
        keyInput.setHint(requiresApiKey() ? "粘贴 sk- 开头的密钥" : "留空沿用 Termux 中的密钥");
        deployBtn.setText(isDeployed() ? "重新部署" : "一键部署");
        for (View control : new View[]{deployBtn, keyInput, open, check, update, rollback}) {
            control.setEnabled(!busy);
            control.setAlpha(busy ? .5f : 1f);
        }
    }

    private void launch() {
        runTask("启动 DSH", true, () -> {
            resumeDsh();
            return "本机服务已启动";
        });
    }

    private static boolean validKey(String key) {
        return key != null && key.length() <= 200 && key.matches("sk-[A-Za-z0-9_-]+");
    }

    private void deploy() {
        final String key = keyInput.getText().toString().trim();
        if (key.isEmpty() ? requiresApiKey() : !validKey(key)) {
            keyInput.setError("请粘贴完整的 sk- 开头的 API Key");
            keyInput.requestFocus();
            return;
        }
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(keyInput.getWindowToken(), 0);
        keyInput.clearFocus();
        runTask("部署", true, () -> {
            doDeploy(key);
            prefs().edit().putString(KEY_DEPLOYED, "1").putString("client-version", bundledVersion()).remove(LEGACY_KEY).apply();
            runOnUiThread(() -> keyInput.getText().clear());
            return "部署完成";
        });
    }

    private interface Task { String run() throws Exception; }

    private void runTask(String label, boolean enterShell, Task task) {
        if (deploying) return;
        setBusy(true);
        logBuf.setLength(0);
        expanded = false;
        setStatus("正在" + label + "…");
        log(label + "…");
        new Thread(() -> {
            try {
                String result = task.run();
                log(result);
                runOnUiThread(() -> {
                    setBusy(false);
                    setStatus(result);
                    if (enterShell) openShell();
                });
            } catch (Exception e) {
                String detail = e.getMessage() == null ? e.toString() : e.getMessage();
                log(label + "失败 · " + detail);
                // A failed check, network timeout or denied permission must never
                // terminate a healthy server or a previously working installation.
                runOnUiThread(() -> {
                    setBusy(false);
                    statusView.setTextColor(Ui.error(this));
                    setStatus(label + "失败 · " + (detail.length() > 110 ? "请查看运行记录" : detail));
                });
            }
        }, "dsh-maintenance").start();
    }
}
