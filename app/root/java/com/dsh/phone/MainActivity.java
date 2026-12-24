package com.dsh.phone;

import com.dsh.phone.common.Assets;
import com.dsh.phone.common.PhoneActivity;
import com.dsh.phone.common.ShRoot;
import java.io.File;

/** Root is used for package installation and the explicit su tool backend.
 * Run DSH as the app UID. Never change the phone's system-wide DNS rules. */
public class MainActivity extends PhoneActivity {
    private String uid;
    @Override protected String modeLabel() { return "Root 版"; }
    @Override protected String backend() { return "root"; }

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

    @Override protected String execute(String script, byte[] input, int timeout) throws Exception {
        ShRoot.Result r = ShRoot.execAs(uid, PREFIX + "/bin/bash -c " + quote(shell(script)), input, timeout);
        if (r.code != 0) throw new Exception(safeError(r.out));
        return r.out;
    }
}
