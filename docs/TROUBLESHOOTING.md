# 排障手册

## 先判断是哪一步出错

| 现象 | 先试这一步 |
| --- | --- |
| 只看到首次设置 | 从 0.2 升级需要首次部署。已有密钥时可留空 |
| 提示沿用已有服务 | 等正在运行的任务完成，再从「手机管理 → 密钥与部署」重新部署 |
| 输入框能打开，但消息发不出 | 检查移动数据、API Key、模型选择和服务额度 |
| 能聊天，无法点击或滑动 | 在 Shizuku 确认服务和授权，再检查小米的模拟输入权限 |
| 从后台回来后一直转圈 | 等待自动恢复，仍然失败时打开「手机管理 → 重新连接」 |
| 找不到更新和刷新 | 展开左侧栏，在底部找「手机管理」和「刷新」 |
| 语音插件已开启，仍提示麦克风权限 | 确认 APK 至少为 0.4.1，检查正在使用的 DSH Phone 版本的麦克风权限 |
| 录音有波形但没有文字 | 检查语音插件中选中的识别服务、网络和凭据，详见[语音转文字](INSTALL.md#语音转文字) |

## 语音与插件

**点麦克风没有弹窗。** 标准版和预览版的权限彼此独立。在系统应用信息中找到当前版本，检查「权限管理 → 麦克风」及系统全局麦克风开关。此前拒绝过授权时，可用应用内的「打开应用信息」前往设置。回到前台后再点麦克风。

**本地识别报 `Local speech is unavailable for android-arm64`。** 当前 SenseVoice 运行库没有此平台的支持，重新下载模型无法解决。愿意将语音发给 DeepSeek 时，在语音插件里选 DeepSeek，或确认「自动」已选中在线服务。若要保持本地处理，请取消录音。服务显示就绪仅表示识别插件找到了凭据，仍需联网完成转写。

**插件提示找不到 pnpm 或开发者工具无法启动。** 确认已完成 0.4.1 应用首次同步。若安装时手机断网，恢复网络后重试，首次使用需能访问 npm。升级后若仍提示找不到 `internal/modules/esm/loader`，核对实际运行的 DSH 核心版本和 APK 版本。插件依赖电脑专用组件时，市场能显示条目也可能无法在手机端运行。

## 连接、授权和部署

### 小米 ADB 安装报 Invalid apk

先核对 APK 的签名和 SHA-256。若系统安装日志同时显示 `Unknown authority guard`，小米的 ADB 安装确认页无法调用 GuardProvider。本项目在小米 17 Pro 上使用 [Installer X 更新流程](INSTALL.md#用-installer-x-更新小米-17-pro)。不要通过关闭安装检查解决。

### 首页停在「选择一个工作区开始」

0.3.0 的自动创建流程无法识别 Android 文档目录。升级到 0.3.1 或更新版后重新部署，再回到首页。若已有会话，系统可能保留手动选择工作区的状态。

### 亮屏后页面不动，Shizuku 却显示正常

HyperOS 可能在熄屏后同时冻结网络和应用，即便 Termux 通知仍在，也可能无法访问手机自己的 127.0.0.1。从左侧栏点「手机管理 → 重新连接」让应用检查网络并唤起 Termux。若仍不通，点「打开 Termux」，等到终端就绪，再返回应用。不要结束 Termux 会话。长期后台运行取决于系统策略，按需检查 Termux、Termux:API 和 DSH Phone 的后台省电选项。

### 安装包提示签名冲突

保留原应用和 Termux。使用包名带 `.preview` 的 Shizuku 预览版，或用原签名库重新构建标准版。预览版需要独立的 Shizuku 授权。

### Shizuku 启动后立即退出

先看 Shizuku 中的运行状态。共享存储中的旧启动脚本可能与新安装的原生库不匹配，命令退出码为 0 仍可能紧接着出现 `librish.so` 加载失败。通过当前 Shizuku 应用重新启动，或在已有授权连接的电脑使用[启动助手](../tools/start-shizuku.sh)。部署页会重新检查服务、授权和实际 UID。

### Termux 无法启动或一直等待结果

先手动打开 Termux，确认能看到命令提示符。非调试构建会改用 RUN_COMMAND，需要系统授权及 Termux 的外部应用设置，见[安装步骤](INSTALL.md)。回调超时后任务可能仍在后台执行。若提示维护锁占用，等当前任务完成再试。

若仅在 Root 部署后出现 `Permission denied`，先确认 Termux 本身能否运行 `node -v`。Root 写入的文件即便属主正确，也可能缺少应用的 SELinux 安全标签。0.4.4 会在维护结束时请系统恢复相关路径的标签。先覆盖升级，必要时重新部署，保留原有 Termux 数据。

### Root 检测成功，读取分辨率或打开设置却报 Failed transaction

先在手机模式中分别执行 `id -u` 和 `wm size`，两次都明确使用已限时开启的系统通道。若第一项返回 0、第二项报错，升级 Root 版到 0.4.4，等待手机工具同步后复测。旧版的命令输出通道可能导致 Android 系统服务拒绝调用。曾执行过写入、发送或安装时，先核对结果，避免重复执行。

### 运行依赖安装失败

在 Termux 检查 `node -v`、`npm -v`、`clang++ --version` 和 `~/.dsh-phone/packages.log`。仅更新 Node 有时会导致 OpenSSL 或 ICU 动态库不匹配。部署会从配置的 Termux 仓库同步所需包。镜像连接失败可先用 `termux-change-repo` 选择可用源，勿关闭证书验证。

### 更新失败或打开后仍要求登录

若能聊天但「检查更新」报 `ENOTFOUND` 或 `ECONNRESET`，先在 Termux 中运行 `npm view @deepseek-ai/dsh@latest version`。0.4.4 起，核心维护和首次下载 pnpm 支持已在 `~/.npmrc` 明确设置的 `registry=https://registry.npmmirror.com`，默认使用官方 npm。镜像的版本同步可能有延迟。请勿公开 .npmrc 的内容。

先从左侧栏的「手机管理」重新打开 DSH。若提示「上游结构变更」，保留当前版本，待对应 APK 更新。试启动失败可检查 `~/.dsh-phone/probe-error.log`。标准版 3080 可能被旧服务占用，预览版使用 3081。切勿公开原始日志、会话内容、Cookie 或登录链接。

### 能打开页面但没有模型回复

本地服务通过自检仅说明接口与插件可用。查看会话的实际结束原因。出现 `TRANSPORT` 时，先在亮屏、网络稳定的状态下重试。若只在锁屏或空闲后复现，再检查 Termux、DSH Phone 的后台联网及省电设置。认证错误另行核对 API Key 和账户状态。

### 可以聊天但无法操作手机

1. 在 Shizuku 查看服务及当前应用的授权。用 `android_shell` 明确指定 `root=true` 执行只读的 `id -u`，通过无线调试启动的系统通道通常返回 2000。0.4.2 起省略参数时默认使用 Termux，返回应用 UID。上游通用 Bash 沙箱对 Android 的支持有限。
2. 如果出现 `INJECT_EVENTS`，检查小米开发者选项中的「USB 调试（安全设置）」，只对可信调试端启用。某些安全窗口不接受模拟输入或截图。
3. 先确认输入框获得焦点。中文输入需要 Termux:API 写剪贴板，再发送粘贴键。目标应用可能拒绝粘贴，需通过屏幕或 UI 层级确认。拼音输入法还可能把英文改写为汉字。可先切换到英文键盘，或在允许覆盖剪贴板时使用 android_text 的 paste=true。按键发送成功后仍要核对输入框，发现错误请先清除本次误输入的内容。
4. 确认 Termux:API 与 Termux 签名匹配，并仅为正在使用的功能授权。若桥接令牌丢失，请从对应版本重新部署。

### 能读单个文件，搜索却提示缺少 ripgrep

从 0.4.2 起，文件搜索使用 Termux 的 `rg`。覆盖升级时只同步脚本，旧环境可能缺少新依赖。连接网络后在「手机管理 → 密钥与部署」重新部署一次，已有密钥可留空。不能通过提高 shell 权限解决缺包问题。

### 切到其他应用以后操作超时

先回到 DSH Phone，核对上一步是否已生效，尤其是输入、提交、发送和安装。新版桥接服务会在执行前拒绝超过启动期限的新协议请求，返回 HTTP 408。普通超时仍有可能发生在操作执行之后，不能据此认定操作没有发生。

1. 在「手机管理」分别打开 DSH Phone 和 Termux 的应用信息，检查小米的省电策略。前台服务通知仍在时也可能发生冻结。
2. 从 Shizuku 版 0.4.4 起，可在同一页查看两个应用的 Android 电池优化状态。标准版和预览版需要分别确认。若确实需要持续后台操作，点「查看系统电池优化」检查当前安装的版本。豁免可能增加耗电，也不能保证系统永不冻结进程。
3. 调整后把 DSH Phone 带回前台，确认能执行只读命令，再切走复测。若打开聊天正常但工具仍超时，可参考[两台手机复测](ANDROID-GATES.md#两台手机复测)，分别检查网页、桥接服务和实际命令。

## 以下为 0.1 和 0.2 的历史记录

下列旧路径、自动授权和全局网络修改不属于当前安装流程。新版本请以上面的处理方式为准。

大部分条目来自小米 13 Pro / Android 14 / Magisk Kitsune 实测；Shizuku 版条目按机制推演，
真机验收后持续补充。

## 部署类

### 一键部署卡在「正在初始化 Termux」
- Termux 首次启动自动解压内置 bootstrap（10~60 秒），日志里会显示轮询进度
- 长时间不动：Root 版看 Termux 是否弹了安装界面、su 授权是否已允许；Shizuku 版确认 Shizuku 处于运行状态

### Shizuku 版提示未检测到 Shizuku / 权限未授予
- 打开 Shizuku App 点「启动」；首次需要无线调试配对（开发者选项 → 无线调试 → 使用配对码）
- 配对授权后回到 DSH Phone 点重试；权限弹窗在 Shizuku 侧，注意切换前台
- 部分系统重启后需要重新打开 Shizuku（其「开机自启」选项可缓解）

### 部署到一半失败
- 先看 App 日志；再看 Termux 内：tail -50 ~/setup-dsh.log
- 网络问题（apt/npm 拉不动）：确认手机能上网；脚本已内置 apt 镜像回退链 + npmmirror，一般无需改
- apt 报 403 Forbidden（常见于 TUNA）：**这不是手机断网**，而是镜像站 WAF/限流，或当前网络出口 IP 被该镜像封禁（手机浏览器能上网不能排除这种可能）。
  当前 setup 脚本会按 TUNA → USTC → BFSU → 腾讯云 → Termux 官方自动回退，并在同一镜像上再试一次强制 IPv4。
  旧版 APK 没有回退逻辑，可在 Termux 里先给 apt 加一个本地源覆盖（旧脚本写的 TUNA 源会被忽略），再回 App 重新部署：
  ```bash
  echo "deb https://mirrors.ustc.edu.cn/termux/apt/termux-main stable main" > "$HOME/termux-ustc.list"
  mkdir -p "$PREFIX/etc/apt/apt.conf.d"
  printf 'Dir::Etc::sourcelist "%s/termux-ustc.list";\nDir::Etc::sourceparts "-";\n' "$HOME" > "$PREFIX/etc/apt/apt.conf.d/99-dsh-ustc.conf"
  apt-get update
  # 然后回到 App 重新点部署（setup 仍会写 TUNA 源，但 apt 实际走上面的 USTC 文件）
  ```
  其他可选源：`https://mirrors.bfsu.edu.cn/termux/apt/termux-main`、`https://packages-cf.termux.dev/apt/termux-main`。

### RUN_COMMAND 一直无响应（Shizuku 版）
- Termux 未装好/bootstrap 未就绪：App 会每 5 秒重试，最长 4 分钟
- Android 10+ 后台启动服务受限：部署时请保持 DSH Phone 在前台
- MIUI 需允许 Termux 与 DSH Phone 的后台弹窗/自启动

### 安装新 APK 报 INSTALL_FAILED_UPDATE_INCOMPATIBLE（或"签名不一致"）
装过 v0.1.0 纯壳的手机：v0.2.0 换用了新签名（旧签名库已遗失），需先卸载旧壳：
adb uninstall com.dsh.phone 后重装。Termux/DSH 环境不受影响，新 APK 部署时会自动复用已有 Termux。
（后续版本签名请务必沿用仓库本地 apk/debug.keystore，勿再遗失。）

### Shizuku 版部署时报 pm install termux 失败（签名冲突）
若手机装过 F-Droid/Play 版 Termux（签名与 GitHub 版不同），自动安装会失败。
处理：先在系统设置卸载旧 Termux（或 adb uninstall com.termux），再点一键部署；
也可保留旧 Termux 改用「手动安装」路线（docs/INSTALL.md 第二节）。
另外 Shizuku 版的就绪探测依赖 Termux 为 debuggable 构建（本包分发的 GitHub 官方构建满足）；

### 发送消息失败：EACCES … session.jsonl.zstd.tmp → link permission denied
DSH 的会话文件用 link()（硬链接）原子发布，安卓 SELinux 对 App uid 拒绝 link。
处理：确保 setup 已跑 patch-dsh-link.mjs（v0.2.2 起内置），或手动执行：
node ~/patch-dsh-link.mjs /data/data/com.termux/files/usr/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai
然后重启 dsh web。

### 手机重启/放后台后 android_* 工具报「bridge call failed」
MIUI 会冻结/回收后台的 DSH Phone 进程（桥随之失联）。处理：打开一次 DSH Phone App（v0.2.2 起打开即自愈）；
系统设置里允许其自启动、电池「无限制」、最近任务加锁。

## 运行类

### pkg 报 Cannot run 'pkg' command as root
Termux 硬性拒绝 root 跑包管理。用 su <UID> -c '...' 以 termux 应用 uid 执行
（先 su -c 'stat -c %u /data/data/com.termux' 拿 uid）。

### pkg 更新时所有镜像都 bad
新版 pkg 的镜像检测依赖 curl，bootstrap 里没有。先 apt-get install -y curl，或直接 apt-get update。
国内网络慢/不通时可换以下任一同版本仓库（签名相同，可随时互切）：
```bash
echo "deb https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main stable main" > "$PREFIX/etc/apt/sources.list"
echo "deb https://mirrors.ustc.edu.cn/termux/apt/termux-main stable main" > "$PREFIX/etc/apt/sources.list"
echo "deb https://packages-cf.termux.dev/apt/termux-main stable main" > "$PREFIX/etc/apt/sources.list"
```
若 TUNA 返回 403，优先切 USTC 或 packages-cf；IPv6 路由异常时加 `apt-get -o Acquire::ForceIPv4=true update`。

### 往 /data/data/com.termux/... 写文件/执行失败（Permission denied）
- 小米的 root 无法 chmod/重定向写 app 数据目录：用 install -m 644/-755 替代 chmod+cp
- su -c 'cmd' 里的 shell 重定向写 app 目录会 EACCES：内容用 install/cp 落盘，或写进脚本文件再执行

### 重启手机后 Termux 目录写不进（FBE）
第一次开机解锁后 CE 存储才可写；无锁屏密码时一般自动解锁。解锁一次即可。

### dsh web 起不来：1 entry did not activate: permission-presets (waiting for service: shell)
主线 web profile 的 shell 提供者是 bash-sandbox（依赖 landlock/koffi，安卓不可用）。
处理：profile 补丁禁用 bash-sandbox，并 insert @deepseek-ai/dsh-bash-local（纯 subprocess 执行器）。

### 会话创建挂起 / agent-preset-invalid：tool-bash waiting for shell、tool-fs-search waiting for subprocess
subprocess 插件因静态 import node-pty（无安卓原生二进制）加载失败 → bash 工具链等待服务。
处理：node patch-dsh.mjs <subprocess-local/lib/index.js> 把 node-pty 改惰性加载，并在 profile 补丁里禁用 permission。

### 点屏幕没反应 / 截图失败：screencap 报 Xzs_* 符号缺失
MIUI 的 screencap 链接 libunwindstack 有符号问题。插件已内置回退：
LD_PRELOAD=/system/lib64/liblzma.so:/system/lib64/libz.so 重试。

### 未 root 手机：android_* 工具报「no su and no Shizuku bridge」
桥（DSH Phone App 的前台服务）没在跑：打开一次 DSH Phone App；开机后也需先开一次（或等开机自启 Receiver 拉起）。
确认 ~/.dsh-bridge-token 与 App 内 token 一致（部署时自动写好，手动改过才需要核）。

### 发消息一直报错：`DeepSeek API request to https://api.deepseek.com failed` / `code: TRANSPORT`
现象：会话日志里每次发送都是 `llm/retry` → `"code":"TRANSPORT"`，重试 2 次后
`turn/end reason:{kind:error}`；同一台手机上浏览器和其它 App 也解析不了域名，但裸 IP
（如 `curl https://223.5.5.5/`）能通 —— 这不是断网，是**全机 DNS 挂了**。
根因：`boot-dsh.sh` 把 `:53` 全部 DNAT 到 `127.0.0.1:53`，而 `dns-fwd.mjs` 后来死了
（2026-09-14 实例：开机约 25 小时后进程消失），重定向却留着 → 所有解析指向无人监听的端口。
诊断与恢复：
```bash
adb shell su -c 'sh /data/adb/service.d/dsh-watchdog.sh status'   # 一眼看全状态
adb shell su -c 'sh /data/adb/service.d/dsh-watchdog.sh once'     # 立即修一轮
```
看门狗（`scripts/dsh-watchdog.sh`，装到 `/data/adb/service.d/`）会在 ≤30 秒内自动拉起
dns-fwd，并在连拉失败时摘掉 `:53` 重定向（fail open）。注意 fail open 只在「网络自带
解析器是好的」时有用：本机常用的那个路由器会下发坏掉的 IPv6 DNS（fe80::5），所以真正
的保护是那 30 秒自愈，不是 fail open。

### 打开 App 白屏，只有一句「DSH 还没起来」
根因：`WebActivity` 只加载一次 `http://127.0.0.1:3080/`，主框架失败就进 `onReceivedError`
的静态兜底页 —— 不重试、没有重试按钮；而 App 启动路径（`resumeDsh()` → `startServices()`
→ `start-dsh.sh`）会 `pkill` 再重启 dsh web，node 启动要 20–30 秒。这一次加载正好落在这个
空窗里，页面就永久停在兜底页（2026-09-14 实例：03:35:07 加载，03:35:3x 服务才起来）。
缓解（已落地）：`start-dsh.sh` 在 3080 已健康时**不再重启**；看门狗让 3080 基本总是活的。
根治（待 APK 重编）：`WebActivity` 改为退避重试 + 兜底页自带自动刷新/重试按钮。
临时自救：退出 App（最近任务里划掉）再打开一次即可。

### 服务端重启后，已经打开的页面要重载吗？
不要。客户端是逐请求 HTTP（`POST /api/<method>`），不是长连接：dsh web 换进程后页面里的
RPC 依然返回 200，实测无需刷新。真正会卡住页面的是 MIUI 把后台 App 冻住（连 CDP 都不响应），
回到前台即恢复。


### 升级到 DSH 0.1.5（含 rc.1/rc.2）手机上要过哪几关
2026-09-14 在 13 Pro 上实测了一遍「0.1.0-rc.6 → 0.1.5-rc.2」，四关都过了才会起来，任何一关不过
都是**加载期报错或永久空转**（不是慢，是不收敛）：

1. **node-pty 惰性加载**：`patch-dsh.mjs` 的调用点锚点变了 —— 0.1.5 在 `async spawnTerminal(spec)`
   里 `terminal = nodePty.spawn(scope?.command ?? file, ...)`。脚本已同时兼容两版。
2. **link→rename**：0.1.5 的 `session-persistence-jsonl` 有三处相关代码，不能只换 import：
   - `defaultFileSystem` 用 `link` 作**简写属性**（去掉 import 会 ReferenceError）；
   - `publishCurrentExclusive` 的 `internals.fs.link(staged, currentPath)` 要换成
     `copyFile(..., COPYFILE_EXCL)`（rename 会搬走调用方还持有的暂存文件）；
   - 原子发布那处才是 `rename`。另外该文件已从 `node:zlib` 引入 `constants`，
     fs/promises 的那个必须起别名（`fsConstants`），否则 `Identifier 'constants' has already been declared`。
3. **sharp**：0.1.5 的 `attachment-local` 在**加载期**就 `import sharp`，而 Android 上 sharp 需要
   `@img/sharp-wasm32` **加它的依赖 `@emnapi/runtime`**（老树里恰好有，新装的扁平树没有）。
   少一个就是 `Could not load the "sharp" module using the android-arm64 runtime`。
4. **客户端打包器（`dsh-client-modules`）**：0.1.5 给每个模块合成「恒等 source map」（把整份源码
   塞进 `sourcesContent` 再 JSON+Buffer），而且**每次插件注册都会重新 compose 一遍全部 bundle**。
   手机上 10.8 MB 客户端产物（其中 `dsh-client-ui-sidebar-documentpreview` 单体 6.9 MB）会让
   boot 永远不收敛：CPU profile 225 秒里 buildCombo 48s、newlineCount 45s、Buffer/utf8Write 62s。
   `patch-dsh-client-modules.mjs` 做两件事：恒等映射降级成空映射（纯 devtools 数据，执行不变）+
   把 flush 的微任务合并改成 150ms 防抖。打完 16 秒起来。

5. **web 鉴权门禁**：0.1.5 的 index 与 `/api/*` 都要求"每进程随机 launch token → 签名 cookie"，
   而 App 的 WebView 打开裸 loopback 地址、也没有地址栏可粘 token，会 401。
   `patch-dsh-web-auth.mjs` 让 **loopback 权威免鉴权**（0.1.5 之前本来就没有鉴权），LAN 仍需 token：
   - `BrowserAuth.authorizeIndex`（index）
   - `Connection.requestRejection`（`/api/*`）

**还要注意第三方插件**：手机 profile 里的 `dsh-mnemon@0.1.2` 在 0.1.5 下会让 UI 抛
`Cannot read properties of undefined (reading 'refreshSnapshot')`（核心 workspace controller 的
getSnapshot）。Mac 上配 0.1.5 的是 `dsh-mnemon@^0.5.5` —— 升级 mnemon（以及 super-injector）
是切到 0.1.5 的前置条件。

**历史上的集成阻塞（已由上面的补丁解决）**：0.1.5 的 web UI 带 **token 门禁**，启动横幅是
`dsh web: http://127.0.0.1:3080/?token=…`；不带 token 访问 `/` 返回 401（带 token 是 303 → cookie）。
APK 里 `WebActivity` 写死加载 `http://127.0.0.1:3080/`，所以直接切到 0.1.5 会看到 401 页面 ——
要么找到关掉/固定 token 的配置，要么改 APK 让它带着 token 打开（root 版可经 su 读横幅）。



### 0.1.5 移植进展与坑（2026-09-16 实测，7 关全过，可升级）
在 13 Pro 上完整试过一次 0.1.0-rc.6 → 0.1.5-rc.2。升级流程见 `docs/UPGRADE-0.1.5.md`。
已解决（补丁都在 scripts/，实测有效）：
1. composer CPU 黑洞（`patch-dsh-client-modules.mjs`）
2. web 鉴权 token 门禁对 loopback 放行（`patch-dsh-web-auth.mjs`）
3. sharp wasm 回退需 `@img/sharp-wasm32` + `@emnapi/runtime`
4. `link→rename/alias` 三处语义 + `constants` 别名（`patch-dsh-link.mjs`）
5. node-pty 惰性加载新锚点（`patch-dsh.mjs`）
6. **`flock` 原生模块在 Android 上直接抛 `ERR_FLOCK_UNSUPPORTED_PLATFORM`**（`process.platform === 'android'`），
   会话日志因此永远写不出来；`patch-dsh-flock-android.mjs` 让它在 android 上退化为无竞争锁。
7. **第 7 关是 4 号补丁自己挖的坑**：改写原子发布时用了 `rename()` 却没把它加进
   `node:fs/promises` 的 import 列表（这一版原始 import 里没有 `rename`，而 0.1.0 的
   import 行本来就有）。于是每次发布都抛 `ReferenceError: rename is not defined`——
   而且是在一个没人 await 的 promise 里，所以**看起来不是报错而是"轮次永不启动"**：
   `session/prompt` 返回 `accepted:true`、目录里只有 `session.lock`、没有
   `session.v3.jsonl.zstd`、进程空闲在 `processTimers`、没有任何对外模型连接。
   记录一下当时的误判：我先怀疑"某个服务/插件在 Android 上永不激活"，用 `--inspect` 抓栈
   只看到 `processTimers`，又用"纯自带 profile 复现"排除了用户预设 —— 全对，但都没指向真凶。
   真正一步到位的手法是把 boot 直接跑出来看它打印什么：`node <tree>/lib/bin.js --profile headless 'say hi'`
   一秒就吐 `dsh: rename is not defined`（web 模式只是把这个异常吞进了静默的 promise）。
   **教训：先用最薄的 surface 复现，别一上来就上完整 web + HTTP 探针。**
   修法：import 补 `rename`（`patch-dsh-link.mjs` 里同时留了"修复已打过补丁的树"的规则）。

8. **附件（图片/文件）在 Android 上永远存不下去**：`dsh-attachment-local` 的持久化会把从目标目录到
   **文件系统根**的每一级祖先目录都 `open()` + `fsync()`。Android 上这两步必然失败：
   `open('/data/data')` → EACCES（应用沙箱，root 除外）、`fsync('/')` → EINVAL（这台机器的内核不接受）。
   任一级失败即中断保存，而错误被会话控制器包成 `session/agent-busy: prompt rejected`——
   完全看不出是附件问题。补丁 `patch-dsh-attachment-fsync.mjs` 对这两类错误放行
   （祖先目录项的 fsync 只是额外保险；文件本身的 fsync 保持不动）。
9. **模型被登记成纯文本**：`settings.yaml` 里一旦写了 `llm-deepseek.models`，它就**整套替换**出厂目录，
   而条目的 `inputModalities` 在 schema 里默认 `["text"]`。于是实测支持图片的 `deepseek-flash`
   会被拒绝（`Model "deepseek-flash" does not support image input.`）。加一行
   `inputModalities: [text, image]` 即可；`deepseek-v4-pro` 确实不支持，别加。

**同一次排查中确认的其他 0.1.5 前置条件**：
- 用户预设的 persona 行 0.1.5 要 `prefix:`（0.1.0 是 `text:`），否则该预设 mount 失败、
  用它的会话直接起不来（报 `$.prefix missing required value`）。用 `scripts/patch-dsh-presets.mjs` 转换。
- `dsh-mnemon` 必须 ≥0.5.x：0.1.2 与 0.1.5 同跑会在轮次收尾抛
  `Cannot read properties of undefined (reading 'filter')`（`agent/turn-stopping` 钩子里），
  表现是模型已经答完、`step/end` 已写、`turn/end` 却是 error。升到 0.5.10 后干净完成。
- 旧 v0 会话**可以**在 0.1.5 里列出与续聊：列表能出标题，续聊会另写一份
  `session.v3.jsonl.zstd`，v0 原件不动。

**混用 home 的两个真实事故（升级/回滚时必须处理）**：
- 0.1.5 会把 `~/.dsh/.credentials.yaml` 改写成新格式（`version: 1` 是数字）；0.1.0-rc.6 读它会直接拒绝启动
  （`value for "version" ... must be a string`）。用真实 home 跑一次新版就会中招。
- 预设的 persona 配置键 0.1.5 用 `prefix:`、0.1.0 用 `text:`，两边来回切都要改。
- `settings.yaml` 里的 `mnemon.displayMode`：mnemon 0.1.2 只认 `sidebar`/`buildin`，
  0.5.10 三个拼写（`sidebar`/`builtin`/`buildin`）都认，所以升上去不用动，回滚要改回 `buildin`。
- 别在真实 home 上试新版：用 `cp -a ~/.dsh ~/h015-real` 克隆一份来演练（`tools/phone-probes/` 里有现成脚本）。

### `dsh --profile headless` 在真实 home 上起不来（ERR_MODULE_NOT_FOUND: dsh-android-control）
home 级 `~/.dsh/cordis.patch.yml` 里的 `insert: dsh-android-control` 会作用到**每一个** profile，
但这个包只装在 `profiles/web/node_modules` 里，所以 headless 一定死在
`Cannot find package 'dsh-android-control' imported from ~/.dsh/profiles/headless/`。
这与 DSH 版本无关（0.1.0 时同样如此），只是别拿它当升级验收。
验收用 `scripts/verify-turn.mjs <port> <home>`：走 web API 建会话发一句话，
看 `sessionStats.turns >= 1`。

### 手机整个断网（DNS 全挂、TCP 数据面 0 字节）
两种常见元凶：
1. v2rayNG/Clash 等 VPN 开着但节点死了：am force-stop <包名>，并关掉其开机自启。
2. 路由器 DHCP 只发坏的 IPv6 DNS（如 fe80::5）：Root 版跑 boot-dsh.sh 的 DNS 修复；
   Shizuku 版改静态 DNS（223.5.5.5）或修路由器。

### dsh web 里侧边栏收起来就找不到（竖屏）
收起时保留 56px 轨道条，☰ 按钮常驻。确认用最新 plugin/lib/client.js 并重启 dsh web（bundle 带 rev 缓存，页面要刷新）。

### 设置面板挤成一列
移动端已改为「顶部横向导航 + 内容全宽」。同上更新 client.js 后刷新。

### Root 版 android_install_apk / android_list_packages 失败（Failed transaction）
DSH 进程 PATH 会让 root shell 命中 Termux 的 `pm` 包装脚本，PackageManager 调用可能失败。
临时方案：让 agent 改用 `android_shell` 执行 `/system/bin/pm ...` 或 `cmd package ...`。
（v0.2.5 已知问题，计划在后续版本统一 root 通道 PATH。）

### 拍照返回成功但文件是 0 字节 / 剪贴板读回空 / confirm 弹窗不出现
Android 14 后台限制：`android_camera_photo`、`android_confirm_dialog`、`android_clipboard`
需要 Termux:API 处于前台。临时方案：调用前让
`com.termux.api/.activities.TermuxAPILauncherActivity` 到前台，再执行工具。

### 录音完成后立刻播放提示 Prepare failed
`android_mic_record` 的 CLI 会提前退出，录音仍在后台写文件。录音后等 1–3 秒再播放；
或确认文件大小不再变化后再交给 `android_play_media`。

### 覆盖安装新 APK 后没有新增工具
旧 DSH 仍在运行时，App 可能直接进入界面而不会刷新 Termux 侧 payload。
临时方案：清空 DSH Phone App 数据后重新一键部署（Termux 环境与 `~/.dsh-api-key` 保留，
重新部署时会复用）；计划在后续版本检测版本变化后强制重部署。



## 通用三板斧

```bash
# 看 dsh 日志
tail -50 ~/dsh-web.log
# 看插件树（确认 android-control/bash-local 在列）
dsh --profile web --dump-config | grep -E 'android|bash'
# 验证会话创建 API
curl -s -X POST http://127.0.0.1:3080/api/session.create -H 'Content-Type: application/json' -d '{"type":"client-request","method":"session.create","rpcId":"t","payload":{}}'
# 验证 Shizuku 桥
curl -s -H 'X-DSH-Token: <token>' -H 'X-DSH-Cmd: id' http://127.0.0.1:36527/exec
```
