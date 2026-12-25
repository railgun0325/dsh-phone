package com.dsh.phone.common;

import android.view.WindowManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Both APKs use the same release manager. Only the Termux transport differs. */
public abstract class PhoneActivity extends WizardActivity {
    protected static final String PREFIX = "/data/data/com.termux/files/usr";
    protected static final String HOME = "/data/data/com.termux/files/home";
    private static final String BASE = HOME + "/.dsh-phone";
    private static final Pattern LOGIN = Pattern.compile("(?m)^DSH_LOGIN=([A-Za-z0-9_-]{20,200})\\s*$");

    protected abstract String backend();
    protected abstract void prepareChannel(boolean install) throws Exception;
    protected abstract String execute(String script, byte[] input, int timeoutMs) throws Exception;
    protected void afterMaintenance(String action) {}
    protected int bridgePort() { return 0; }
    protected String bridgeToken() throws Exception { return ""; }

    @Override protected boolean requiresApiKey() { return false; }
    @Override protected Class<?> shellActivityClass() { return WebActivity.class; }
    @Override protected void syncClient() throws Exception { install("sync", ""); }
    @Override protected void doDeploy(String apiKey) throws Exception { install("deploy", apiKey); }
    @Override protected void updateCore() throws Exception { install("update", ""); }
    @Override protected String checkCoreUpdate() throws Exception {
        prepareChannel(false);
        return runManager(BASE + "/current", "check", null, 60000).trim();
    }
    protected String rootControl(String action) throws Exception {
        if (!backend().equals("root") || !action.matches("root-(open|close|status)")) {
            throw new Exception("当前版本不支持此操作");
        }
        prepareChannel(false);
        return runManager(BASE + "/current", action, null, 30000).trim();
    }
    @Override protected void resumeDsh() throws Exception {
        prepareChannel(false);
        capture(runManager(BASE + "/current", "resume", null, 150000));
    }
    @Override protected void restartDsh() throws Exception {
        prepareChannel(false);
        capture(runManager(BASE + "/current", "restart", null, 150000));
    }
    @Override protected void rollbackCore() throws Exception {
        prepareChannel(false);
        capture(runManager(BASE + "/current", "rollback", null, 300000));
    }

    protected static String quote(String s) {
        return "'" + s.replace("'", "'\\''") + "'";
    }
    protected static String shell(String script) {
        return "export HOME=" + HOME + " PREFIX=" + PREFIX + " PATH=" + PREFIX +
            "/bin:/system/bin; umask 077; cd " + HOME + " || exit 1; " + script;
    }

    private void install(String action, String key) throws Exception {
        runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
        try {
            prepareChannel(!action.equals("sync"));
            if (key.isEmpty()) {
                execute("test -s " + HOME + "/.dsh-api-key || { echo '没有保存的 API Key，请先粘贴密钥'; exit 1; }", null, 10000);
            }
            String release = BASE + "/releases/" + UUID.randomUUID();
            log("准备独立安装目录…");
            execute("mkdir -p " + release, null, 15000);
            send("payload", release);
            JSONObject input = new JSONObject().put("key", key).put("bridge", bridgeToken()).put("port", bridgePort());
            log("检查运行依赖并试启动 DSH。首次下载可能需要数分钟，请保持网络连接。");
            setStatus("正在检查运行环境和安卓工具…");
            capture(runManager(release, action, input.toString().getBytes(StandardCharsets.UTF_8), 2100000));
        } finally {
            runOnUiThread(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
        }
    }

    private void send(String asset, String dest) throws Exception {
        String[] children = getAssets().list(asset);
        if (children != null && children.length > 0) {
            for (String child : children) {
                if (!child.matches("[A-Za-z0-9._-]+")) throw new Exception("安装资源名称不合法");
                send(asset + "/" + child, dest + "/" + child);
            }
            return;
        }
        try (InputStream in = getAssets().open(asset); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) bytes.write(buffer, 0, n);
            // Remote stdin may not signal EOF. Read exactly the advertised byte count.
            execute("mkdir -p " + dest.substring(0, dest.lastIndexOf('/')) +
                " && head -c " + bytes.size() + " > " + dest +
                " && test \"$(wc -c < " + dest + ")\" -eq " + bytes.size(), bytes.toByteArray(), 30000);
        }
    }

    private String runManager(String dir, String action, byte[] input, int timeout) throws Exception {
        String command = "test -f " + dir + "/phone.sh || { echo '请先用本版重新部署'; exit 1; }; " +
            (input == null ? "" : "head -c " + input.length + " | ") +
            PREFIX + "/bin/bash " + dir + "/phone.sh " + action + " " + backend() + " " + bridgePort();
        try {
            return execute(command, input, timeout);
        } finally {
            afterMaintenance(action);
        }
    }

    protected static String safeError(String message) {
        String clean = LOGIN.matcher(message).replaceAll("").trim();
        return clean.isEmpty() ? "命令失败，请检查 Termux 与系统权限" : clean.substring(0, Math.min(clean.length(), 700));
    }

    private void capture(String result) throws Exception {
        Matcher match = LOGIN.matcher(result);
        if (!match.find()) throw new Exception("本机服务未返回有效的登录凭据");
        getSharedPreferences("dsh-phone", MODE_PRIVATE).edit().putString("web-token", match.group(1)).apply();
        String message = match.replaceAll("").trim();
        if (!message.isEmpty()) log(message);
    }
}
