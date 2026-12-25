package com.dsh.phone;

import android.app.AlertDialog;
import android.widget.Button;
import android.widget.LinearLayout;
import com.dsh.phone.common.Assets;
import com.dsh.phone.common.PhoneActivity;
import com.dsh.phone.common.ShRoot;
import com.dsh.phone.common.Ui;
import java.io.File;

/** Root is used for package installation and the explicit su tool backend.
 * Run DSH as the app UID. Never change the phone's system-wide DNS rules. */
public class MainActivity extends PhoneActivity {
    private String uid;
    @Override protected String modeLabel() { return "Root 版"; }
    @Override protected String backend() { return "root"; }

    @Override protected void addServiceButtons(LinearLayout body) {
        LinearLayout controls = card(body);
        controls.addView(Ui.text(this, "Root 系统工具", 16, true));
        controls.addView(hint("启动时默认关闭。开启后，当前 DSH 服务的所有会话都能调用插件的 Root 通道。重启服务后需重新开启。"), lp(8));
        Button open = Ui.button(this, "检测并开启 30 分钟", false);
        open.setOnClickListener(v -> new AlertDialog.Builder(this)
            .setTitle("允许插件使用 Root？")
            .setMessage("将以 Termux 身份运行 su 检查 UID。授权后，系统工具可操作其他应用并修改系统设置。请只运行可信任务。\n\n这里的停止按钮只阻止插件发起新的 su 命令。要彻底撤销 Termux 的权限，请使用超级用户管理器。")
            .setNegativeButton("取消", null)
            .setPositiveButton("检测并开启", (d, w) ->
                runTask("检测 Root", false, () -> rootControl("root-open")))
            .show());
        controls.addView(open, lp(10));
        LinearLayout row = Ui.row(this);
        Button status = Ui.button(this, "查看状态", false);
        status.setOnClickListener(v -> runTask("检查状态", false, () -> rootControl("root-status")));
        row.addView(status, Ui.weight());
        Button stop = Ui.button(this, "停止新调用", false);
        stop.setOnClickListener(v -> runTask("关闭 Root 通道", false, () -> rootControl("root-close")));
        row.addView(stop, Ui.weight());
        controls.addView(row, lp(8));
    }

    @Override protected void prepareChannel(boolean install) throws Exception {
        log("检查 Root 与 Termux…");
        ShRoot.Result access = ShRoot.exec("id -u", 12000);
        if (access.code != 0 || !access.out.trim().equals("0")) {
            throw new Exception(ShRoot.denied(access) ? ShRoot.deniedHint(access) : "需要 Root 权限，未 Root 请使用 Shizuku 版。");
        }
        if (install) {
            for (String name : new String[]{"termux", "termux-boot", "termux-api"}) {
                String pkg = "com." + name.replace('-', '.');
                if (ShRoot.exec("pm path " + pkg, 10000).out.contains("package:")) continue;
                File apk = new File(getFilesDir(), name + ".apk");
                Assets.extract(this, name + ".apk", apk);
                ShRoot.Result r = ShRoot.exec("pm install -r -S " + apk.length() + " < " + quote(apk.getAbsolutePath()), 300000);
                if (r.code != 0 || !r.out.contains("Success")) {
                    if (name.equals("termux")) throw new Exception("Termux 安装失败 · " + safeError(r.out));
                    log("可选组件 " + name + " 安装失败 · " + safeError(r.out));
                }
            }
        }
        uid = ShRoot.exec("stat -c %u /data/data/com.termux", 12000).out.trim();
        if (!uid.matches("[1-9][0-9]+")) throw new Exception("无法识别 Termux 用户，请重新部署");
        if (!ready()) {
            if (!install) throw new Exception("请打开 Termux 完成初始化后重新部署");
            ShRoot.exec("am start -n com.termux/.app.TermuxActivity", 15000);
            int tries = 90;
            while (!ready()) {
                if (--tries == 0) throw new Exception("请先打开 Termux 完成首次初始化");
                Thread.sleep(1500);
            }
        }
        if (install && ShRoot.execAs(uid, "test -w " + HOME, 8000).code != 0) {
            ShRoot.exec("chown " + uid + ":" + uid + " " + HOME + " && chmod 700 " + HOME, 8000);
        }
    }

    private boolean ready() {
        return ShRoot.execAs(uid, "test -x " + PREFIX + "/bin/bash", 8000).code == 0;
    }

    @Override protected void afterMaintenance(String action) {
        // su <uid> can create app_data_file:s0 without the app's categories.
        // Let Android restore the package labels, including on a partial
        // dependency install. Keep normal reconnects off the recursive path.
        if (action.equals("check") || action.equals("root-status") || action.equals("root-close")) return;
        boolean packages = action.equals("deploy") || action.equals("update");
        boolean release = packages || action.equals("sync") || action.equals("rollback");
        String base = HOME + "/.dsh-phone";
        String restore;
        if (release) {
            restore = "/system/bin/restorecon -DR " + base + (packages ? " " + PREFIX : "") +
                " && for f in " + HOME + "/.termux/boot/boot-dsh.sh " + HOME + "/.dsh-api-key; do " +
                "if [ -f \"$f\" ]; then /system/bin/restorecon -D \"$f\" || exit 1; fi; done";
        } else {
            String files = action.equals("root-open") ? base + "/root-window" : base + "/pid " + base + "/web.log";
            restore = "for f in " + files + "; do if [ -f \"$f\" ]; then /system/bin/restorecon -D \"$f\" || exit 1; fi; done";
        }
        if (ShRoot.exec(restore, release ? 120000 : 10000).code != 0) {
            log("系统未能恢复 Termux 文件安全标签，请检查 Termux 能否单独启动。");
        }
    }

    @Override protected String execute(String script, byte[] input, int timeout) throws Exception {
        ShRoot.Result r = ShRoot.execAs(uid, PREFIX + "/bin/bash -c " + quote(shell(script)), input, timeout);
        if (r.code != 0) throw new Exception(safeError(r.out));
        return r.out;
    }
}
