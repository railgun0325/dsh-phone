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

/** Launches the conversation directly. Settings are built only on explicit request. */
public abstract class WizardActivity extends Activity {
    private static final String KEY_DEPLOYED = "deployed";
    private static final String LEGACY_KEY = "api_key";

    protected TextView statusView;
    protected TextView logView;
    protected EditText keyInput;
    protected Button deployBtn;
    private Button open, check, update, restart, rollback, showLog;
    private ProgressBar progress;
    private LinearLayout maintenance;
    private final StringBuilder logBuf = new StringBuilder();
    private boolean expanded, starting, fromWeb;
    private Button retry, manage;
    private LinearLayout recovery;
    protected abstract void syncClient() throws Exception;
    private volatile boolean deploying;

    protected abstract String modeLabel();
    protected abstract Class<?> shellActivityClass();
    protected abstract void doDeploy(String apiKey) throws Exception;
    protected abstract void resumeDsh() throws Exception;
    protected abstract void restartDsh() throws Exception;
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

    private String clientBuild() {
        try {
            return bundledVersion() + "/" + getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return bundledVersion();
        }
    }

    protected boolean isDeployed() {
        // 0.2 used the same marker but did not have a managed host or login.
        return "1".equals(prefs().getString(KEY_DEPLOYED, null))
            && getSharedPreferences("dsh-phone", MODE_PRIVATE).contains("web-token");
    }

    protected SharedPreferences prefs() {
        return getSharedPreferences("dsh_phone", MODE_PRIVATE);
    }

    protected void openShell() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            Intent i = new Intent(this, shellActivityClass());
            i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (!fromWeb && !getIntent().getBooleanExtra("manage", false)) i.putExtra("newConversation", true);
            if (starting) i.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION);
            startActivity(i);
            finish();
        });
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        fromWeb = getIntent().getBooleanExtra("fromWeb", false);
        if (isDeployed() && !getIntent().getBooleanExtra("manage", false)) {
            starting = true;
            showConnection();
            launch();
            return;
        }
        showSettings();
        if (isDeployed() && fromWeb && getIntent().getBooleanExtra("confirmRestart", false)) {
            confirmRestart(true);
        }
    }

    // MainActivity is a public launcher. An Intent can open the question
    // but only a tap in the native dialog can authorize a service restart.
    private void confirmRestart(boolean fromMarket) {
        new AlertDialog.Builder(this)
            .setTitle("重启 DSH 以加载插件？")
            .setMessage("保留当前核心、会话和密钥。有任务正在运行时将取消重启。")
            .setNegativeButton("取消", (d, w) -> { if (fromMarket) openShell(); })
            .setOnCancelListener(d -> { if (fromMarket) openShell(); })
            .setPositiveButton("重启", (d, w) -> runTask("重启 DSH", true, () -> {
                restartDsh();
                return "已重启 DSH";
            })).show();
    }

    private void showConnection() {
        LinearLayout page = Ui.vbox(this, 28);
        page.setGravity(Gravity.CENTER);
        progress = new ProgressBar(this);
        progress.setIndeterminateTintList(ColorStateList.valueOf(Ui.accent(this)));
        page.addView(progress, dp(this, 28), dp(this, 28));
        statusView = hint("正在连接…");
        statusView.setGravity(Gravity.CENTER);
        statusView.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        page.addView(statusView, lp(14));
        recovery = Ui.row(this);
        retry = Ui.button(this, "重试", true);
        retry.setOnClickListener(v -> launch());
        manage = Ui.button(this, "手机管理", false);
        manage.setOnClickListener(v -> {
            starting = false;
            getIntent().putExtra("manage", true);
            showSettings();
            renderLog();
        });
        recovery.addView(retry, Ui.weight());
        recovery.addView(new View(this), dp(this, 10), 1);
        recovery.addView(manage, Ui.weight());
        page.addView(recovery, lp(16));
        Ui.mount(this, page);
    }

    private void showSettings() {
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
        if (fromWeb) {
            Button back = Ui.button(this, "‹", false);
            back.setContentDescription("返回对话");
            back.setTextSize(28);
            back.setBackgroundResource(android.R.drawable.list_selector_background);
            back.setOnClickListener(v -> finish());
            brand.addView(back, dp(this, 48), dp(this, 48));
        } else {
            ImageView icon = new ImageView(this);
            icon.setImageResource(getApplicationInfo().icon);
            brand.addView(icon, dp(this, 56), dp(this, 56));
        }
        LinearLayout identity = Ui.vbox(this, 0);
        identity.addView(Ui.text(this, isDeployed() ? "手机管理" : "设置 DSH Phone", 23, true));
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

        open = Ui.button(this, fromWeb ? "重新连接" : "打开 DSH", !fromWeb);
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
                prefs().edit().putString("client-version", clientBuild()).apply();
                return "已回退，可打开 DSH";
            })).show());
        restart = Ui.button(this, "重启 DSH", false);
        restart.setOnClickListener(v -> confirmRestart(false));
        LinearLayout service = Ui.row(this);
        service.addView(restart, Ui.weight());
        service.addView(new View(this), dp(this, 10), 1);
        service.addView(rollback, Ui.weight());
        maintenance.addView(service, lp(8));

        Button configure = Ui.button(this, "密钥与部署", false);
        configure.setVisibility(isDeployed() ? View.VISIBLE : View.GONE);
        body.addView(configure, lp(16));
        LinearLayout setup = card(body);
        setup.setVisibility(isDeployed() ? View.GONE : View.VISIBLE);
        configure.setOnClickListener(v -> {
            boolean expand = setup.getVisibility() != View.VISIBLE;
            setup.setVisibility(expand ? View.VISIBLE : View.GONE);
            configure.setText(expand ? "收起密钥与部署" : "密钥与部署");
            if (!expand) keyInput.getText().clear();
        });
        setup.addView(Ui.text(this, "DeepSeek API Key", 16, true));
        keyInput = Ui.keyField(this, "粘贴 sk- 开头的密钥");
        // Migrate an older installation once. New deployments keep the key in
        // Termux only. Never put its value in saved state, logs or Intents.
        String saved = prefs().getString(LEGACY_KEY, "");
        if (!isDeployed() && validKey(saved)) keyInput.setText(saved);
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
        if (isDeployed() && !clientBuild().equals(prefs().getString("client-version", null))) {
            setStatus("手机工具待更新，请展开「密钥与部署」。密钥留空即可沿用。");
        }
    }

    protected TextView hint(String label) {
        TextView t = Ui.text(this, label, 13, false);
        t.setTextColor(Ui.muted(this));
        t.setLineSpacing(dp(this, 2), 1);
        return t;
    }

    protected LinearLayout card(LinearLayout body) {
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
            if (logView != null) renderLog();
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
        if (starting) {
            recovery.setVisibility(busy ? View.GONE : View.VISIBLE);
            statusView.setTextColor(Ui.muted(this));
            return;
        }
        statusView.setPadding(busy ? dp(this, 10) : 0, 0, 0, 0);
        statusView.setTextColor(Ui.accent(this));
        open.setVisibility(isDeployed() ? View.VISIBLE : View.GONE);
        maintenance.setVisibility(isDeployed() ? View.VISIBLE : View.GONE);
        keyInput.setHint(requiresApiKey() ? "粘贴 sk- 开头的密钥" : "留空沿用 Termux 中的密钥");
        deployBtn.setText(isDeployed() ? "重新部署" : "一键部署");
        for (View control : new View[]{deployBtn, keyInput, open, check, update, restart, rollback}) {
            control.setEnabled(!busy);
            control.setAlpha(busy ? .5f : 1f);
        }
    }

    private void launch() {
        runTask("启动 DSH", true, () -> {
            String version = clientBuild();
            if (starting && !version.equals(prefs().getString("client-version", null))) {
                setStatus("正在更新手机工具，保留会话和密钥…");
                try {
                    syncClient();
                    prefs().edit().putString("client-version", version).apply();
                    return "手机工具已更新";
                } catch (Exception failure) {
                    log("未切换手机工具 · " + failure.getMessage());
                    // Preserve access during a running turn or a failed trial.
                    runOnUiThread(() -> android.widget.Toast.makeText(this,
                        "沿用已有服务。手机工具可稍后在「手机管理」更新。", android.widget.Toast.LENGTH_LONG).show());
                }
            }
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
            prefs().edit().putString(KEY_DEPLOYED, "1").putString("client-version", clientBuild()).remove(LEGACY_KEY).apply();
            runOnUiThread(() -> keyInput.getText().clear());
            return "部署完成";
        });
    }

    protected interface Task { String run() throws Exception; }

    protected void runTask(String label, boolean enterShell, Task task) {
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
                    if (isFinishing() || isDestroyed()) return;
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
                    if (isFinishing() || isDestroyed()) return;
                    setBusy(false);
                    statusView.setTextColor(Ui.error(this));
                    setStatus(label + "失败 · " + (detail.length() > 110 ? "请查看运行记录" : detail));
                });
            }
        }, "dsh-maintenance").start();
    }
}
