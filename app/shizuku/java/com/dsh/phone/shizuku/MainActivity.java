package com.dsh.phone.shizuku;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.widget.Button;
import android.widget.LinearLayout;
import com.dsh.phone.common.Ui;

import com.dsh.phone.common.Assets;
import com.dsh.phone.common.PhoneActivity;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import rikka.shizuku.Shizuku;

/** Non-root phone. Device control requires Shizuku. Termux has two transports. */
public class MainActivity extends PhoneActivity {
    private static final String SHIZUKU = "moe.shizuku.privileged.api";
    private static final String RUN_COMMAND = "com.termux.permission.RUN_COMMAND";
    private boolean useIntent;
    private volatile CountDownLatch permission;

    @Override protected String modeLabel() { return "Shizuku 版 · 免 Root"; }
    @Override protected int bridgePort() { return BridgeService.port(this); }
    @Override protected String backend() { return "shizuku"; }

    @Override protected void addServiceButtons(LinearLayout body) {
        body.addView(hint("重启手机后请先启动 Shizuku。小米设备若在锁屏后断网，请检查 Termux 和本应用的后台省电设置。"), lp(12));
        LinearLayout links = Ui.row(this);
        for (String pkg : new String[]{SHIZUKU, "com.termux"}) {
            Button open = Ui.button(this, "打开 " + (pkg.equals(SHIZUKU) ? "Shizuku" : "Termux"), false);
            open.setOnClickListener(v -> {
                Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
                if (launch != null) startActivity(launch);
                else setStatus("尚未安装，请先执行部署");
            });
            links.addView(open, Ui.weight());
        }
        body.addView(links, lp(8));
    }

    private boolean installed(String name) {
        try {
            getPackageManager().getPackageInfo(name, 0);
            return true;
        } catch (PackageManager.NameNotFoundException ignored) { return false; }
    }

    private void ensureShizuku() throws Exception {
        if (!installed(SHIZUKU)) {
            Assets.extract(this, "shizuku.apk", new File(getFilesDir(), "shizuku.apk"));
            Uri uri = Uri.parse("content://" + getPackageName() + ".apk/shizuku.apk");
            startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            throw new Exception("请安装并启动 Shizuku，完成无线调试配对后返回重试。");
        }
        for (int i=0; i<25 && !ShizukuExec.binderReady(); i++) SystemClock.sleep(100);
        if (!ShizukuExec.binderReady()) {
            throw new Exception("Shizuku 未运行。请在 Shizuku 中通过无线调试启动，重启手机后需再启动一次。若启动后立即停止，请使用项目的启动助手。");
        }
        if (!ShizukuExec.hasPermission()) {
            setStatus("请在 Shizuku 弹窗允许 DSH Phone");
            CountDownLatch result = new CountDownLatch(1);
            Shizuku.OnRequestPermissionResultListener listener = (request, grant) -> {
                if (request == 1000) result.countDown();
            };
            Shizuku.addRequestPermissionResultListener(listener);
            try {
                Shizuku.requestPermission(1000);
                result.await(90, TimeUnit.SECONDS);
            } finally {
                Shizuku.removeRequestPermissionResultListener(listener);
            }
            if (!ShizukuExec.hasPermission()) throw new Exception("请在 Shizuku 的授权管理中允许本应用");
        }
        ShizukuExec.Result probe = ShizukuExec.exec("id -u", 10000);
        if (!probe.ok() || !probe.out.trim().matches("2000|0")) throw new Exception("Shizuku 已连接，但系统命令执行失败");
    }

    @Override protected void prepareChannel(boolean install) throws Exception {
        log("检查 Shizuku 服务及执行权限…");
        ensureShizuku();
        if (install && !installed("com.termux")) installTermux("termux");
        if (!installed("com.termux")) throw new Exception("缺少 Termux，请重新部署");
        if (install) {
            for (String pkg : new String[]{"termux-api", "termux-boot"}) {
                if (!installed("com." + pkg.replace('-', '.'))) {
                    try { installTermux(pkg); }
                    catch (Exception e) { log("可选组件 " + pkg + " 未安装 · " + e.getMessage()); }
                }
            }
        }
        // Probe run-as independently. Non-debuggable distributions require
        // Termux's official RUN_COMMAND contract, not a four-minute bootstrap wait.
        ShizukuExec.Result probe = ShizukuExec.exec("run-as com.termux id -u", 8000);
        useIntent = !probe.ok() || !probe.out.trim().matches("[0-9]+");
        if (useIntent) {
            checkIntentChannel();
            log("已连接 Termux · RUN_COMMAND");
        } else {
            if (!bootstrapReady()) {
                if (!install) throw new Exception("请先打开 Termux 完成初始化，再重新部署");
                ShizukuExec.exec("am start -n com.termux/.app.TermuxActivity", 15000);
                setStatus("正在等待 Termux 初始化…");
                int attempts = 90;
                while (!bootstrapReady()) {
                    if (--attempts == 0) throw new Exception("请打开 Termux 完成首次初始化后再部署");
                    SystemClock.sleep(1500);
                }
            }
            log("已连接 Termux · run-as");
        }
        bridgeToken();
        BridgeService.start(this);
        for (int i=0; i<50 && !BridgeService.listening(); i++) SystemClock.sleep(100);
        if (!BridgeService.listening()) throw new Exception("本地桥启动失败，请检查端口 " + bridgePort() + " 是否被占用");
        if (install && Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 9002));
        }
    }

    private boolean bootstrapReady() throws Exception {
        return ShizukuExec.exec("run-as com.termux /system/bin/sh -c " + quote("test -x " + PREFIX + "/bin/bash"), 8000).ok();
    }

    private void checkIntentChannel() throws Exception {
        if (checkSelfPermission(RUN_COMMAND) != PackageManager.PERMISSION_GRANTED) {
            setStatus("请允许在 Termux 中执行命令");
            permission = new CountDownLatch(1);
            runOnUiThread(() -> requestPermissions(new String[]{RUN_COMMAND}, 9001));
            permission.await(90, TimeUnit.SECONDS);
        }
        if (checkSelfPermission(RUN_COMMAND) != PackageManager.PERMISSION_GRANTED)
            throw new Exception("Termux 不支持 run-as。请允许 DSH Phone 在 Termux 中执行命令。");
        TermuxExec.Result probe = TermuxExec.sh(this, "printf READY", 15000);
        if (!probe.ok() || !probe.stdout.contains("READY"))
            throw new Exception("请先打开 Termux。在 ~/.termux/termux.properties 设置 allow-external-apps=true 并执行 termux-reload-settings，再重试。");
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == 9001 && permission != null) permission.countDown();
    }

    @Override protected String execute(String script, byte[] input, int timeout) throws Exception {
        if (useIntent) {
            TermuxExec.Result result = TermuxExec.exec(this, TermuxExec.TERMUX_BASH,
                new String[]{"-c", shell(script)}, input == null ? null : new String(input, StandardCharsets.UTF_8),
                HOME, true, timeout);
            if (!result.ok()) throw new Exception(safeError(result.stderr + result.stdout + (result.errmsg == null ? "" : result.errmsg)));
            return result.stdout;
        }
        ShizukuExec.Result result = ShizukuExec.exec("run-as com.termux " + PREFIX +
            "/bin/bash -c " + quote(shell(script)), input, timeout);
        if (!result.ok()) throw new Exception(safeError(result.err + result.out));
        return result.out;
    }

    @Override protected synchronized String bridgeToken() throws Exception {
        AtomicFile file = new AtomicFile(new File(getFilesDir(), "bridge-token"));
        if (file.getBaseFile().isFile()) {
            String old = new String(file.readFully(), StandardCharsets.US_ASCII);
            if (old.matches("[0-9a-f]{64}")) return old;
        }
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) hex.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        FileOutputStream out = file.startWrite();
        try {
            out.write(hex.toString().getBytes(StandardCharsets.US_ASCII));
            file.finishWrite(out);
        } catch (Exception e) {
            file.failWrite(out);
            throw e;
        }
        return hex.toString();
    }

    private void installTermux(String asset) throws Exception {
        log("安装 " + asset + "…");
        try (InputStream in = getAssets().open(asset + ".apk"); ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
            byte[] data = new byte[65536];
            int n;
            while ((n = in.read(data)) > 0) buf.write(data, 0, n);
            ShizukuExec.Result result = ShizukuExec.exec("pm install -S " + buf.size(), buf.toByteArray(), 300000);
            if (!result.ok() || !result.out.contains("Success"))
                throw new Exception("安装失败 · " + safeError(result.err + result.out));
        }
    }
}
