# 安装与升级 · DSH Phone 0.4

[下载三个版本及校验文件](https://github.com/railgun0325/dsh-phone/releases/tag/v0.4.0) · [升级已有安装](#升级已有安装) · [故障排查](TROUBLESHOOTING.md)

## 先选对包

- 未 Root 的 ARM64 主力机优先用 Shizuku 版。已有旧版且签名不同，用文件名带 `shizuku-preview` 的预览版，桌面名称为「DSH Phone 预览」。
- 相同包名和签名才可以覆盖安装。遇到「签名不一致」请保留旧版及 Termux 数据。并排安装只隔离 Android 应用和服务端口，Termux、系统权限状态、API Key 和当前运行目录会共用。
- 仅在已配置 su 的手机上选择 Root 版。应用安装组件需要超级用户权限。Termux 发起系统操作时也可能触发独立的 su 授权。

## 免 Root 安装

1. 在 Android 11 或更新系统上，按 [Shizuku 官方指南](https://shizuku.rikka.app/guide/setup/)完成无线调试配对和启动。应用内也可以从「一键部署」打开随包附带的 Shizuku 安装界面。重启手机后需重新启动 Shizuku。
2. 已有 Termux 时，打开一次并等待初始化完成。若缺失，部署会尝试安装随包附带的 GitHub ARM64 版本及配套组件。系统可能要求确认安装。Termux、Termux:Boot、Termux:API 的签名来源须匹配，已有其他来源的安装时请优先保留数据。
3. 打开 DSH Phone，首次使用时粘贴 DeepSeek API Key。在 Termux 已有 `~/.dsh-api-key` 时可留空。点「一键部署」或「重新部署」，按提示授予 Shizuku 权限。
4. 先检查 Shizuku 实际命令身份。能使用 `run-as com.termux` 时会直接在 Termux 身份下部署。如系统提示改用 [Termux RUN_COMMAND](https://github.com/termux/termux-app/wiki/RUN_COMMAND-Intent)，仅在信任调用应用时允许它在 Termux 中执行命令。在 `~/.termux/termux.properties` 设置一行 `allow-external-apps=true`，执行 `termux-reload-settings` 后重试。该设置会影响其他持有执行权限的应用。
5. 首次准备需访问 Termux 镜像和 npm，可能升级 Termux 共享的 Node.js 及配套库，其他 Termux 程序也会使用这些版本。请保持网络稳定并留出安装和保留前一版所需的空间。
6. 自动进入网页后，打开左侧栏，从底部「手机管理」返回原生页面。相机、麦克风、位置及通知功能根据需要在系统设置中授权给对应应用。锁屏后后台联网取决于系统省电策略。

如果已配对的电脑可用，Shizuku 旧版启动脚本遇到库加载失败时，可以使用 `bash tools/start-shizuku.sh <adb-serial>`。它只在已授权的设备上调用已安装版本的启动器并检查进程。无需将配对码写入文件。

## Root 安装

确认设备已经有可用的 su。安装 Root 版，打开 Termux 完成初始化，再进入 DSH Phone 的首次设置。填写密钥，点「一键部署」，按需确认超级用户授权。Termux 本身仍以应用身份运行 DSH。若设备未配置 su，请使用 Shizuku 版。

## 升级已有安装

先等正在执行的任务结束。覆盖安装前可用 Termux 备份工作区和配置，妥善保管含密钥的文件。安装新 APK 后，根据来源选择对应步骤。

| 当前安装 | 下一步 |
| --- | --- |
| 0.3.x 或更新版本 | 沿用同一款 APK。首次打开时同步内置工具并试启动，保留已安装的核心版本。若提示沿用已有服务，等空闲后再启动，或从「手机管理 → 密钥与部署」手动重新部署。 |
| 0.2.x | 完成首次设置，进入独立的 `~/.dsh-phone/data`。保留原来的 `~/.dsh`，不会自动导入旧会话、插件和预设。 |
| 旧签名与新包不一致 | 请勿为此删除 Termux。可选择独立包名的 Shizuku 并行版并单独授权。 |
| 切换 Root、Shizuku 或并行版 | 请在目标应用中部署一次。所有版本共用 `~/.dsh-phone/current` 和 `~/.dsh-api-key`，不要同时维护。 |

已有密钥时输入框留空即可。默认工作区位于 `~/Documents/deepseek-harness/default-workspace`，属于 Termux 私有存储。需要更换密钥时填入新值后点「重新部署」，成功切换后才写入。

标准版使用 3080 端口。旧服务仍占用端口时，请从原启动入口正常停止它，或使用预览版的 3081 端口。预览版保留旧开机脚本。标准版在 Termux:Boot 可用时会创建或更新本项目的启动脚本，需打开一次 Termux:Boot。开机后 Shizuku 授权和后台运行仍由系统管理。

## 语音输入和插件

以下步骤适用于 0.4.1 及以上版本。手机使用独立的 Web 配置，不会自动导入电脑上的插件数据、记忆或会话。

### 语音转文字

1. 在「插件」中启用「语音输入」。使用已有 DeepSeek 登录或 API Key 时，可保留「自动」并确认识别服务为 DeepSeek。当前 DSH 自带的 SenseVoice 本地引擎不支持 Android ARM64。
2. 点输入框旁的麦克风，给当前安装的 DSH Phone 授予「仅在使用中允许」或「本次使用允许」。看到波形后再说话。输入框录音由应用的 WebView 发起，和手机工具调用 Termux:API 录音分别授权。
3. 点右侧方块结束录音。在线识别会把这段音频发送给所选服务，可用移动数据。当前默认录音上限为 120 秒，到时会自动结束并尝试转写。想放弃时请在录音中点左侧 × 或侧滑返回。转写的文字留在草稿里，点发送才进入对话。

### 安装社区插件

从「插件」页安装 npm 包，可先装 `dshmarket`。启用后在左侧栏打开「插件市场」，搜索插件，再从「已安装」查看版本和更新。首次安装会从 npm 准备专用的 pnpm，位于 `~/.dsh-phone/tools/`。普通启动和 APK 同步不需要这次下载。

| 想做什么 | 可安装的 npm 包 | 入口 |
| --- | --- | --- |
| 查找和更新插件 | `dshmarket` | 插件市场 |
| 查看使用量、费用估算、缓存命中和工具调用 | `dsh-context` | 上下文洞察 |
| 管理本机记忆和项目档案 | `dsh-mnemon` | 记忆系统 |

插件可能读写工作区、使用网络，并调用当前环境提供的工具。先核对发布者、包名和要求。涉及桌面窗口、电脑专用程序或原生模块的插件需逐一验证。若插件提示必须重启，先结束运行中的任务，在市场中选「立即重启」并确认，或从「手机管理 → 重启 DSH」重新加载插件。

开发者工具按需开启。在右下角仪表图标中选「打开 NodeJS 诊断」，侧滑返回关闭面板。调试数据可能包含请求详情和凭据，请勿公开日志或转发调试端口，使用结束后可在「插件」中关闭。

## 核心维护

从左侧栏底部打开「手机管理」。横屏若只显示一列图标，先展开侧栏。系统返回手势或左上角箭头可回到原对话。

| 操作 | 何时使用 | 影响 |
|---|---|---|
| 重新连接 / 打开 DSH | 重启、返回管理页或连接中断 | 重新检查服务和插件，必要时启动 |
| 重启 DSH | 安装或更新插件后需要重新加载 | 检查会话是否空闲，重启当前核心并刷新登录信息，保留回退版本 |
| 检查更新 | 比较已安装版本和 npm 的 latest 标签 | 不切换版本 |
| 更新核心 | 获取上游 DSH 的新版本 | 先试启动，检测到正在运行的会话时会暂停切换 |
| 回退到上一版 | 更新后遇到兼容问题 | 切换到前一份程序和插件，保留数据及当前密钥 |
| 密钥与部署 → 重新部署 | 更换密钥、更新 APK 后同步脚本或修复授权 | 保留当前核心版本，重新部署随包插件和脚本 |

上游 latest 可能是候选版。新版本未通过兼容检查时，查看「运行记录」及[排障手册](TROUBLESHOOTING.md)。如果新版改变了数据格式，回退程序无法撤销该变化。应用的界面、原生桥和兼容补丁仍通过 APK 更新。

## 用 Installer X 更新小米 17 Pro

已安装 Installer X Revived 且电脑已配对时，可用以下命令指定安装器。脚本显式指定安装活动，不更改系统默认应用，也不会回退到系统安装器。Mac 需配置 Android SDK、JDK 和 adb。第一行只检查 APK 签名及 Installer X 可用性，第二行传输 APK 并打开 Installer X。

```bash
bash tools/install-installerx.sh --check "$serial" out-release/dsh-phone-shizuku-preview-v0.4.1.apk
bash tools/install-installerx.sh "$serial" out-release/dsh-phone-shizuku-preview-v0.4.1.apk
```

将 `serial` 设为 `adb devices` 中已配对手机的序列号。在 Installer X 内确认安装，核对安装后的程序版本。脚本不会修改 Installer X 的权限设置。

## 验证

管理页的部署检查不会调用模型。在 Termux 中也可执行只读自检，标准版把下方的 3081 改成 3080。

```bash
node ~/.dsh-phone/current/verify-turn.mjs 3081 "$HOME" --health
```

`HEALTH_OK` 表示本机登录、会话列表和安卓插件状态正常。去掉 `--health` 会创建一个新会话并发出一次真实请求，可能产生费用。完整验收还需在手机上核对实际回复和工具执行效果。
