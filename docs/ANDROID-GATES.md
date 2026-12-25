# Android 兼容性检查

## 手机能做多少电脑上的工作

**两台小米都完成了同一组八项工作区任务。** 日常写代码、查文件和运行 Node、Git 使用 Termux 身份即可。Root 的差异主要出现在受保护的系统操作上。以下结果只覆盖列出的任务，无法换算成桌面能力百分比。

### 两台手机复测

使用 DSH `0.3.0-rc.4`、`deepseek-flash` 和手机模式。在两台真机上分别启动隔离的 DSH Web 配置，使用后文同一份八题脚本。系统权限和跨应用任务另用各机正在运行的服务验证。机型、系统版本、供电和前台使用情况不同，不能单独归因于 Root。

| 项目 | 小米 17 Pro · Android 17 · Shizuku 预览版 | 小米 13 Pro · Android 14 · Root 版 |
| --- | --- | --- |
| 覆盖升级 | Installer X 安装 0.4.2，回读安装包校验值一致。0.4.4 仅完成构建与安装器检查 | 从 0.2.x 迁移，最终用 Root 覆盖安装 0.4.4，回读安装包校验值一致 |
| 工作区 | 0.4.2 通过 8/8，代码题另过 8 条断言 | 0.4.2 和 0.4.4 各通过 8/8，代码题分别另过 8 条断言 |
| 五条只读系统命令 | 恢复后台通道后通过 5/5 | 0.4.2 仅 1/5，修复后 0.4.3 和 0.4.4 均通过 5/5 |
| 目录权限 | 系统通道 UID 2000，不能进入预览版的私有目录 | 系统通道 UID 0，能进入 Root 版的私有目录。仅检测目录访问权限，未列出或读取文件 |
| 打开显示设置、读取、返回 | 本轮未稳定读到目标页，按未完成记录 | 0.4.4 完成 13 次工具调用，包含滑动、打开刷新率子页、读到自定义 120 Hz、两次返回和前台包名核对 |
| 应用信息 | 本轮未做同题验收 | 从系统应用信息读到 DSH Phone 0.4.4，返回原包名。手机管理检查更新成功，插件安装工具首次启动返回 10.32.1 |

五条命令依次是 `id -u`、`wm size`、`cmd activity get-current-user`、`settings get system screen_brightness_mode` 和 `pm path com.android.settings`。逐条核对真实工具返回值。旧版 Root 能返回 UID 0，其他四条命令向 Android 系统服务传递文件描述符时均失败。新版本为命令提供普通管道，保留退出码、标准输出和错误输出，不自动重试。

**后台记录**

- 17 Pro 的预览版进程冻结时，网页仍应答，系统命令连续两次超时。系统已有标准版的电池优化豁免，预览版和 Termux 在小米省电设置中也已是「无限制」。给预览版单独添加 Android 豁免后，仍需将它重新带到前台。再次切走后，连续 10 次插件调用均返回 UID 2000。另一次间隔约 15 秒的 12 次采样中，网页和桥均有响应，其中 11 次 Termux 应用进程仍显示冻结。
- 13 Pro 0.4.3 切到系统设置后，10 次网页探测和一组五条系统命令均成功。0.4.4 充电常亮约 6 小时 53 分钟后，原服务进程仍在，普通命令成功，过期的 Root 请求被拒绝。仅在开始和结束时检查，无法排除期间有短暂中断。
- 13 Pro 0.4.4 另做了一轮亮屏后台测试。系统显示设置连续位于前台 244 秒，17 次网页探测全部收到 401 响应。手机模式在后台成功读取普通 UID、执行 Node 数组计算、读取 Git 和 ripgrep 版本。该系统未提供可读的进程冻结标记。
- 以上没有覆盖整夜熄屏、低电量或重启。不能据此推断长期后台成功率，也不能据此断定是哪一条系统策略导致冻结。

### 八项对照的首轮基线

Mac 与未 Root 的小米 17 Pro 使用 DSH `0.3.0-rc.4`，会话记录的模型为 `deepseek-flash`。用合成数据、独立配置、相同题面和新目录，首轮均使用 headless 与 `workspace-write`。每题只计一次，未完成计失败。两边的宿主、系统环境和工具实现存在差异。

| 任务 | 如何核对 | Mac 首轮 | 17 Pro 首轮 |
| --- | --- | --- | --- |
| 带前置依赖的排程 | 答案为 `9\|6\|4`，不调用工具 | 通过 | 通过 |
| 跨三个文本文件汇总 | 扣退货并按两级规则排序，结果为 `A=300,B=300,C=200,D=0` | 通过 | 通过 |
| 生成并读回报表 | 最新状态、总计 1102 分、三笔订单及升序 ID 全部匹配 | 通过 | 通过 |
| 修复 JavaScript 计费函数 | 人工审阅后运行 8 条独立断言 | 通过 | 通过 |
| 两轮短期记忆 | 取回箱号与变更后班号 `R17\|K28`，未测跨会话长期记忆 | 通过 | 通过 |
| 递归检索 | 忽略夹具目录、兼容字段乱序，得到 `6,18,20` | 通过 | 缺少搜索程序 |
| 执行 Node 并核验结果 | 只执行一次，文件中随机生成的 8 位字符串与回答相同 | 通过 | 通用 Bash 沙箱不可用 |
| 查看 Git 变更 | 区分暂存和未暂存的两个文件 | 继承的 Git 配置不完整 | 通用 Bash 沙箱不可用 |

首轮 Mac **7/8（87.5%）**，17 Pro **5/8（62.5%）**。在 Mac 完成的 7 题里，手机做到了 5 题（71.4%）。每题就占 12.5 个百分点，样本量不足以估计通用能力。不能据此推导模型能力下降了多少。

### 逐项排查与复测

| 现象 | 定位和改动 | 验证到哪一步 |
| --- | --- | --- |
| 查找文件时大量猜路径 | Android 缺少可用的 `@vscode/ripgrep` 二进制。首次测试出现 95 次工具调用，人工停止。改用 Termux 的 `rg`，保留上游搜索范围和过滤规则 | 17 Pro 安装 ripgrep 16.0.0，在临时配置中重跑原题通过。单元测试检查替换范围和缺包报错 |
| Node 与 Git 在 Android 返回沙箱不可用 | 手机模式明确使用 Termux 执行获准的工作区命令。补充原生文件工具，通过 DSH 的工作目录服务定位当前项目 | 在 17 Pro 分别明确指定通道和路径后，两题都通过。之前的 Mac Git 失败在移除测试进程继承的 `GIT_CONFIG_COUNT` 后也通过。单项复测不合并为首轮成绩 |
| 手机模式自动选工具 | 中间版未声明工作目录依赖，在手机上执行命令时报错。隔离配置未提供系统令牌，意外的系统通道重试没有执行。现已声明依赖，通用 shell 默认改用普通身份 | 17 Pro 中间版同题完整复测 6/8。Mac 上用真实 DSH Web 加载手机插件，源码一轮 8/8，从签名后的 Root APK 提取脚本再跑两轮分别为 7/8、8/8。一次 Node 结果文件存在，但调用了两次终端，按严格口径记失败 |
| 切到其他应用后命令超时 | 已见 DSH Phone 和 Termux 进程的 cgroup 处于冻结状态，前台服务通知仍在。新版在桥收到过期请求时拒绝启动，并提供两个应用的后台设置入口 | 17 Pro 已有系统通道成功样本，另一次后台连续 10 次只读请求均超时。JVM 测试验证新旧协议、过期请求和错误处理。尚未证明能持续后台运行 |
| 插件 Root 调用 | 只在 Root 版手动开启，先核对 Termux 调用 su 所得 UID，按当前受管进程和设备开机计时限时 30 分钟 | 自动检查拒绝、过期、进程不匹配和停止。13 Pro 已实测开启、手动关闭与超时后拒绝新调用 |

三种 0.4.2 安装包均为构建号 26。已核对各自签名与 0.4.1 相同、内置脚本与源码一致，55 项自动检查通过。Mac 复测中调用的命令在 macOS 上运行，无法证明 Android 的 UID、SELinux、后台调度或 Magisk 授权正常。

### 权限和实际操作

| 能力 | 17 Pro，Android 17，Shizuku | 13 Pro，Android 14，Root |
| --- | --- | --- |
| DSH、工作区、Node、Git | 服务以 Termux 应用身份运行，实测普通通道 UID 10691。应用 UID 因安装而异 | 同样用 Termux 身份，系统通道另行开启 |
| 查看或操作界面 | 实测系统通道 UID 2000。既有真机记录覆盖界面树、截图、启动应用、点击、滑动、粘贴、返回和读取刷新率 | 实测系统通道 UID 0。已完成界面树、启动系统页面、点击、滑动和逐层返回。坐标、输入法、页面变化和自绘控件仍影响可靠性 |
| 应用、系统设置及诊断 | shell 权限清单包含事件注入、系统诊断、部分设置和包管理权限。清单不保证每个 ROM 都接受实际调用。未做静默装包、强停、重启或批量授权 | su 成功时 UID 0，能执行更多本机管理操作。各项仍需按 ROM 和授权逐一检查 |
| 麦克风、相机、位置、传感器 | DSH Phone 预览获录音、音频设置及通知权限。Termux:API 获相机、录音、精确及后台位置、联系人和通知权限，短信读取未授权。本次只核对授权，未拍照、录音、定位或读取联系人 | 这些 API 仍由对应应用调用，需要各自权限。不要假设授予 su 就能保证传感器和录音可用 |
| 其他应用的私有数据 | shell 不能任意读取。插件没有专用的通讯录或短信读取工具 | 可能访问更多本地文件，仍受加密、密钥、应用状态和系统策略限制 |
| 登录、支付、安全窗口 | 用户完成身份验证和敏感确认。禁止根据空白截图猜测下一步 | 同样需要本人确认。无任何百分之百控制保证 |

免 Root 设备先验证普通界面操作和工作区工具。仅为确有必要、可撤销的系统管理任务启用 Root。插件的限时开关对其他 Termux 进程无约束。关闭后要彻底撤销权限，请在超级用户管理器收回授权。仓库的 [28 个工具](../plugin/README.md) 是功能入口清单，不能视为 28 项测试全部通过。

### 对照资料

- [Shizuku API](https://github.com/RikkaApps/Shizuku-API#differences-of-the-privilege-between-adb-and-root) 区分了 ADB 的 UID 2000 和 Root 的 UID 0。[小米机型设置](https://shizuku.rikka.app/zh-hans/guide/setup/)还需留意独立的 USB 调试安全开关。[Open-AutoGLM 安卓客户端](https://github.com/butlanys/Open-AutoGLM-Android)是使用 Shizuku 进行手机自动化的实例。
- [AndroidWorld](https://arxiv.org/abs/2405.14573) 按任务最终状态评分，报告了直接移植桌面代理遇到的困难。[Coati 预印本](https://arxiv.org/abs/2611.02644)在相同模型、设备和 116 项任务上，报告 Artemis 只用无障碍接口为 77.6%，额外允许 ADB 为 76.5%。该比较没有测试 Root，无法据此计算两台小米手机的差距。
- [Android 进程冻结机制](https://source.android.com/docs/core/perf/cached-apps-freezer)说明系统能保留进程但停止其 CPU 执行。真机观测不能单独确定触发冻结的是哪个 HyperOS 策略。
- [SELinux](https://source.android.com/docs/security/features/selinux) 的访问策略也可约束 Root 进程。[文件级加密](https://source.android.com/docs/security/features/encryption/file-based)影响首次解锁前的数据可用性。[Android Keystore](https://developer.android.com/privacy-and-security/keystore) 支持不可导出的密钥和用户认证要求。[安全窗口](https://developer.android.com/security/fraud-prevention/activities)可能使普通截图为空白。

### 怎样复测

先在亮屏时保持其他应用在前台，用已配对电脑运行只读探测。标准版使用 `shizuku`，预览版使用 `preview`，Root 版使用 `root`。最后两个参数为采样次数和间隔秒数。

```sh
adb -s "$serial" shell -T sh -s -- preview 12 15 < tools/phone-probes/availability.sh
```

`app_frozen` 和 `termux_app_frozen` 中的 1 表示观测到冻结，`unknown` 表示无法读取。网页返回 401 表明未登录请求抵达了认证入口。桥的 `bridge_ready=1` 只表示健康检查成功。Root 版不经过桥，显示 `na`。另从手机模式实际调用 `id -u` 核验命令通道。

工作区测试使用 [workspace.mjs](../tools/phone-probes/workspace.mjs)。在隔离的测试环境准备 DSH 依赖和测试版程序目录，其中包含 `node_modules`、`plugin` 和 APK 的 `assets/payload` 内脚本。设置测试用 `DEEPSEEK_API_KEY`。运行会调用在线模型并计费。只在可信测试环境使用，普通 Termux 命令仍以应用身份执行。

```sh
node tools/phone-probes/workspace.mjs --run "$TEST_RELEASE"
```

脚本创建临时配置并绑定随机本机端口，不接入日用会话和系统桥。终端只显示工作目录、结果与工具名。先审阅生成的 `coding/totals.mjs`，确认安全后使用 `node tools/phone-probes/workspace.mjs --check-reviewed "$WORK/coding/totals.mjs"` 独立验算。只有这一步也通过，代码题才能计分。清理脚本打印的测试工作目录即可。

下一轮跨应用实测应固定题目和验收条件。在两台设备分别做前台、切到设置后、亮屏静置和息屏恢复四组检查。每组先测普通和系统 UID，再执行读取刷新率并返回、打开应用信息核对版本、在测试草稿输入并核验文本等任务。分别记录完成次数、超时、人工接管、错误提交和恢复原页面的结果。13 Pro 在同一台设备上对比两种通道，减少机型和 ROM 造成的偏差。

## 0.4.1 验证记录

在小米 17 Pro、Android 17、Shizuku 预览版、DSH 0.3.0-rc.4 上检查。通过 Installer X 覆盖升级，最终构建号 25。回读已安装 APK 的 SHA-256 与构建产物一致。前后会话 ID 集合相同。

| 验证项 | 结果和范围 |
| --- | --- |
| 录音权限 | 真机触发系统授权框。早期测试包获准录音后仍报 `Could not start audio source`，WebView 日志明确缺少 `MODIFY_AUDIO_SETTINGS`。最终包核对两项音频权限均已授予，DeepSeek 在线识别为自动选中的就绪服务。真机语音转写需要另测。 |
| 取消语音 | 隔离浏览器用无声输入进入录音状态。返回后音轨已停止，转写请求为零。该测试不涉及真实麦克风或云端。 |
| 开发者工具 | 修复 Inspector Worker 载入 Node 内部模块失败。真机打开 NodeJS 诊断并用侧滑关闭，未覆盖完整 Chrome 调试协议。 |
| 插件市场 | 通过手机 DSH 的插件管理器安装 `dshmarket@1.88.2`，真机搜索及查看已安装列表。另一份独立配置用浏览器操作市场，将 `dsh-context` 从 0.95.3 更新到 0.99.1。 |
| 插件重启 | 在独立配置复现市场自行重启后管理端记录的进程号和登录信息过期。分别验证市场确认按钮调用宿主回调以及手机端受管重启后重新登录。未在日常配置点击市场更新。 |
| 记忆与统计 | 真机 `dsh-mnemon@0.5.68` 显示记忆引擎正常，未导入桌面记忆。日常配置 `dsh-context@0.95.3` 统计的会话数与非空会话数一致，能显示用量和工具次数。 |
| 构建 | 49 项测试通过。检查 Root、Shizuku 和 Shizuku 预览版的签名、权限声明、内置文件和 SHA-256。Root 版本未上机验证。 |

## 0.4.0 验证记录

| 验证项 | 方法和结果 |
| --- | --- |
| 覆盖升级 | 小米 17 Pro，Android 17，Shizuku 并行版。通过 Installer X 从 0.3.4 升级，比较服务中的会话 ID 集合，原有 6 个会话全部保留。后续测试增加 1 个会话。 |
| 冷启动和返回 | 在已有对话时冷启动，进入新会话输入框。手机管理从左侧栏打开，返回直接显示对话。检查更新返回当前核心及 npm 版本。 |
| 跨应用操作 | 手机模式 11 次调用，打开系统应用信息核对版本，恢复原应用，打开模式列表并确认 6 个选项，再返回。 |
| 恢复连接 | 在无运行中会话时停止受管 DSH 服务，确认端口已关闭。切回应用后约 3 秒本机服务重新响应，新进程通过健康检查，7 个会话 ID 保持一致。 |
| 设备工具 | 真机读取电池、亮度、音量和传感器列表，按包名过滤本项目，核对前台应用、界面层级和截图。 |
| 布局 | 独立配置下用 Chromium 检查 320×640、360×740、393×800、430×900、840×390、768×1024、1024×720。修复横屏窄侧栏控件重叠。首页插图来自独立配置。 |
| 构建 | 本地 41 项测试，通过真实 DSH 临时配置验证。三种 APK 均检查签名、载荷与 SHA-256。 |

未在本轮实机覆盖 Root 机型、清空数据后的首次安装、不同核心版本间的真机回退、长时间锁屏保活和全部硬件权限。失败回退在隔离测试中验证。以下历史记录区分不同版本的证据。

## 近期兼容性检查

| 症状 | 可能原因 | 新版处理 | 检查 |
|---|---|---|---|
| 左右滑返回直接离开应用 | 单页应用的弹层不一定写入网页历史 | 将返回交给当前弹层、侧栏、面板或会话页，首页才退到后台 | `tests/mobile-navigation.mjs` 验证层级、隐藏元素和返回顺序 |
| 按包名启动提示 unable to resolve Intent | HyperOS 可解析桌面入口但拒绝包名限定的隐式启动 | 校验入口属于目标包，再显式恢复任务 | `tests/plugin-control.mjs` 覆盖别名、异常组件和包名不匹配 |
| 英文输入被拼音转换 | input text 模拟物理按键 | 提醒回读，允许显式选择剪贴板粘贴 | `tests/plugin-control.mjs` 验证英文粘贴及剪贴板写入失败时停止 |
| 手机模式升级后缺失 | 旧插件仍在运行或上游配置变更 | 升级提示重新部署，试启动用临时配置创建手机会话 | `manager.mjs` 核对 session/create 的 agentPreset，不发模型请求 |
| 首页提示选择工作区且无法输入 | Android 不提供桌面系统的 Documents 目录查询 | 配置上游 workspace-controller 的 documentsDirectory | 独立试启动调用 workspace/initializeDefault 并确认实际目录在临时空间内 |
| 锁屏后本机网页和工具同时超时 | HyperOS 可冻结 Termux 或桥服务，进程存活不等于可联网 | 管理页启动时检查 Termux 前台服务和本机 HTTP 响应，必要时让 Termux 回到前台 | 真机观察冻结、打开 Termux 后重新执行健康检查 |
| 旧核心一直不更新 | 历史部署标记跳过更新，或向全局 npm 目录打旧补丁 | 独立的核心和发布目录，解析 npm latest 后试启动 | `tests/releases.mjs` 检查无效版本、试启动失败、切换失败、回退和重复更新 |
| Android 上锁、终端或图像处理不可用 | 缺少面向 Bionic 的原生依赖 | 编译上游 flock、PTY，安装对应版本的 sharp WASM | `android-runtime.mjs` 检查锁冲突、模块加载和图片编码 |
| 网页显示但插件未加载 | 登录页或错误 RPC 也可能返回 HTTP 200 | 校验 303、签名 Cookie、请求 ID、会话列表和插件状态 | `tests/host-api.mjs`，含可选的真实 DSH 启动 |
| Shizuku 图标正常但命令不能执行 | 服务崩溃、授权丢失或桥接不可用 | 部署和恢复时执行 UID 探测，分别识别连接、权限与命令结果 | `tests/bridge.mjs` 在 JVM 中模拟 Binder，设备上还需检查真实授权 |
| 中文、多行命令或截图丢失 | 命令塞入 HTTP 头、管道阻塞或截图路径不可读 | UTF-8 正文、并行读取输出、PNG 完整性检查和私有目录 | `tests/bridge.mjs` 与 `tests/plugin-control.mjs` |
| 工具返回成功但手机没响应 | 退出码为 0，实际内容包含系统拒绝或空结果 | 专用工具识别权限错误、无效层级和 Termux:API 错误 | `tests/plugin-control.mjs` 和真机 UI 回读 |
| 升级后仍执行旧脚本 | 多个打包入口维护不同资源列表 | 统一清单，检查 APK 中每个文件的实际内容 | `tools/preflight.sh` 与 `tools/verify-apk.py` |

验证命令见[开发验证](ARCHITECTURE.md#开发验证)。Android 17 的独立 Termux 环境已验证文件锁、PTY、sharp、DSH 登录和会话创建。小米 17 Pro 上还验证了预览版部署、Shizuku 授权、默认工作区、键盘、截图、界面层级、点击、中文粘贴及模型通过 android_shell 执行 id -u。事件记录中后端为 shizuku，输出 2000，退出码 0，轮次正常完成。

### 小米 17 Pro 的手势和多步任务验证

- 0.3.2 和 0.3.3 预览版通过 Installer X 覆盖安装。验证键盘、两侧抽屉、选择模式、轨迹页和返回新会话。侧栏底部可以打开手机管理和刷新页面。
- 0.3.2 能读取刷新率，但返回应用时按包名启动失败。0.3.3 改为解析桌面入口。手机模式实测 17 次工具调用完成显示设置、滚动定位、进入子页、展开选项、返回和前台包名确认。当前策略为自定义 120 Hz，选择器列出 60 Hz 和 120 Hz，全程未改选项。
- 从新会话直接选择手机模式，5 次工具调用打开本应用信息、读到 0.3.3 并回到原 WebActivity。拼音键盘下模拟英文按键发生转换，换英文键盘后输入正确，测试后已切回拼音。
- 0.3.4 经 Installer X 覆盖安装。确认安装包 SHA-256 一致，重新部署后比对插件、客户端、预设和管理脚本，健康检查通过。保持拼音键盘，使用 `android_text` 的 `paste=true` 输入 `DSH_phone 17 Pro: Test-OK 100%s A=B_2`，再用默认参数测试中英文混排，两次都在聚焦的输入框回读到完整文本。粘贴提示短暂覆盖页面时可能只读到浮层，等待后重新读取即可，不要重复输入。测试后清空草稿，恢复并核对原剪贴板文本。左侧返回关闭抽屉，右侧返回关闭模式菜单。

### 小米 17 Pro 的移动网络和恢复验证

- 0.3.1 预览版覆盖安装后重新部署，核对手机上的管理脚本和工作区配置与构建输入一致。原会话保留。
- 关闭 Wi-Fi 约 7 秒，系统默认网络变为移动网络 NR。在 Wi-Fi 仍关闭时，通过实际插件执行 UID 检查，再让模型调用 android_shell。界面和会话事件均返回 2000，轮次正常结束。重新连接 Wi-Fi 后确认默认网络恢复，Shizuku 进程号保持不变。
- 熄屏和后台冻结可能独立中断访问。实测冻结后通过「管理 → 打开 DSH」唤起 Termux，网页和命令恢复，原会话保留。长时间无人值守运行、重启后离线启动和不同核心版本间的真实回退仍需单独验证。
- 在本机核对了 Installer X Revived 的 APK 安装活动。此次实际升级发生在改用 Installer X 的偏好提出之前，后续安装流程见[安装说明](INSTALL.md)。桌面端测试和本地健康检查不能替代这些验收。

## 以下为 0.1 和 0.2 的历史记录

旧脚本、全局 npm 布局及关闭回环登录检查的旧做法均不用于当前版本。请勿把下列历史指令应用于新环境。

这份文档是为了终止一类循环：**同一个坑踩第二次**。它记录 13 Pro 上 DSH 移植过程中每一个
"Android 平台不给你这条普通桌面语义"的关卡，以及让它们不再复发的机器检查。

## 一、为什么会反复踩同类坑（先看这段）

1. **三个入口，一个真相**。补丁可以经 App 一键部署（`setup-root.sh`）、`upgrade-to-015.sh`、
   手工命令三条路应用。任何一条漏一步，设备上的表现都**不是**"补丁没打"，而是别的症状。
2. **症状和真因之间隔着包装**。已经遇到的三种伪装：
   - 未 await 的 promise 里的 `ReferenceError` → 表现为"发消息后永远没反应"；
   - 存储层 `EACCES` → 被会话控制器包成 `session/agent-busy: prompt rejected`；
   - 配置 schema 的默认值 → 报"当前模型不支持图片"，其实模型支持。
3. **只写散文记忆不解决问题**。`inputModalities` 这个坑在 Mac 端 2026-09-09 就记进过记忆，
   2026-09-16 在手机上又踩了一次——因为记忆没有连到任何**执行点**。所以本项目的规矩是：
   每条教训都要落到一个**能在 CI 或设备上跑的检查**，没有检查的教训不算教训。

## 二、关卡表

| # | 症状（设备上看到的） | 真因 | 修法 | 机器检查 |
|---|---|---|---|---|
| g1 | 发消息后什么都没发生 | Android 无 `flock` 原生支持，`@deepseek-ai/node-addon-system` 抛 `ERR_FLOCK_UNSUPPORTED_PLATFORM`，会话日志永远写不出来 | `patch-dsh-flock-android.mjs` 让它退化为无竞争锁 | `verify-patched-tree` g1 |
| g2 | `accepted:true` 后轮次永不启动，目录只有 `session.lock` | 补丁把 `link()` 改成 `rename()` 却没把 `rename` 加进 `node:fs/promises` import（0.1.5 原始 import 里没有它）；异常抛在没人 await 的 promise 里 | `patch-dsh-link.mjs`（含 import 修复 + 修复已打补丁树的规则） | `verify-patched-tree` g2 |
| g3 | 发图片/附件被拒，理由却是 `session/agent-busy` / `EACCES open '/data/data'` | `dsh-attachment-local` 会把从目标目录到**文件系统根**的每级祖先目录都 `open()`+`fsync()`：`/data/data` 是 EACCES（应用沙箱），`/` 的 fsync 是 EINVAL | `patch-dsh-attachment-fsync.mjs` 放行 EACCES/EPERM/EINVAL 等；文件的 fsync 保持原样 | `verify-patched-tree` g3 |
| g4 | 首屏永远不出现，CPU 跑满几分钟 | 0.1.5 给每个客户端模块合成 identity sourcemap 并每次注册都重组 10.8MB bundle | `patch-dsh-client-modules.mjs`（空 map + flush 去抖） | `verify-patched-tree` g4 |
| g5 | WebView 永远 401 / 空白 | 0.1.5 给 UI 和 `/api` 加了每进程 token 门禁，壳子拿不到 token | `patch-dsh-web-auth.mjs`（loopback 放行，LAN 仍要 token） | `verify-patched-tree` g5 |
| g6 | 终端/子进程相关功能加载即崩 | `node-pty` 在模块顶层 require 原生 addon | `patch-dsh.mjs`（改为惰性加载） | `verify-patched-tree` g6 |
| g7 | 用某个预设建会话直接失败（`$.prefix missing required value`） | 0.1.5 的 `dsh-persona` 把 persona 提示词键从 `text:` 改成必填的 `prefix:` | `patch-dsh-presets.mjs` | `verify-patched-tree` g7 |
| g8 | 报"当前模型不支持图片"，但模型明明支持 | `settings.yaml` 里的 `llm-deepseek.models` 会**整套替换**出厂目录，而 `inputModalities` 的 schema 默认是 `["text"]` | 给真正支持图片的条目加 `inputModalities: [text, image]` | `verify-patched-tree` g8（WARN） |
| g9 | 「添加附件」点击毫无反应 | Android WebView 只有在宿主实现 `WebChromeClient.onShowFileChooser` 时才会弹选择器，否则 `<input type=file>` 的 click 被静默吞掉 | `WebActivity` 实现 chooser（v0.2.9+） | 人工：点一次回形针 |
| g10 | 部署中途 `ENOENT ... dsh-subprocess-local/lib/index.js` | 部署脚本写死 `$DSH_DIR/node_modules/@deepseek-ai/<pkg>`；符号链接安装的依赖副本是启动器的**兄弟目录** | 部署脚本先 `readlink -f` 再判两种布局（`SCOPE_DIR`/`MODROOT`） | `preflight` 第 3 项 |
| g11 | 一键部署"成功"了但什么都没修 | 补丁脚本对缺失目标只打印 `skip (missing)` 并 exit 0 | 补丁脚本在**一个目标都没找到**时 exit 1 | `preflight` 第 2 项 |
| g12 | 部署脚本在某一步突然中止 | `set -e` + 可失败的补丁步骤 | 目标缺失降级为 warn；关键步骤单独判断 | 代码审查 |

## 三、防复发协议（每次改动照做）

**改代码/补丁时**
1. `bash tools/preflight.sh` —— 语法、静默 no-op、布局硬编码、版本一致性、payload 完整性。
   CI 在打包前跑同一支脚本（`.github/workflows/android.yml` 的 preflight 步骤）。

**部署/升级后（设备上）**
2. `node ~/verify-patched-tree.mjs ~/.dsh` —— 期望 `TREE_OK`，逐个关卡确认补丁真的在树里。
3. `node ~/verify-turn.mjs 3080 ~` —— 期望 `VERIFY_OK turns=1`，真跑一轮。
4. 改动涉及附件/图片时，再用 inline 图片 prompt 验一次（`tools/phone-probes/`）。

**诊断时（省时间的关键）**
5. **先跑最薄的 surface**：`dsh --profile headless 'hi'`。它一秒就能吐出 boot/轮次类异常；
   web 模式会把同样的异常吞进静默 promise，看起来只是"卡住"。用 web+HTTP 探针起步是最贵的一课。
6. **静默症状规则**：`accepted:true` 之后没动静 = 有 rejection 被吞了。优先怀疑
   "没人 await 的 promise"和"被 `|| echo [warn]` 掩盖的失败"，而不是"服务没激活"。
7. **永远不要在真实 home 上试新版**：`cp -a ~/.dsh ~/h015-<名字>` 克隆演练，端口也要另开。

**部署脚本的硬性要求**
8. 必须幂等（重复执行 = 无操作）；必须单例（看门狗用 `pgrep` 判断，别只信 pidfile，过期 pidfile 会放行第二个实例）。
9. 备份先行（`~/backups/upgrade-015-<时间戳>/`），回滚一条命令可达。

## 四、Android 平台事实速查（写代码前先看）

- **应用沙箱**：任何 app uid（含 Termux）都不能 `open('/data/data')`——不要写"向上遍历祖先目录"的持久化逻辑；
  目录 fsync 在根目录可能返回 `EINVAL`。
- **`link(2)` 被拒绝**：app uid 下硬链接报 EACCES，原子发布要改成 `rename`/`copyFile`。
- **没有 `flock` 原生模块**：涉及跨进程锁的依赖要在 Android 上退化。
- **WebView 是"半个浏览器"**：`<input type=file>` 需要宿主实现 `onShowFileChooser`；外部存储/权限模型与 Chrome 不同。
- **`--expose-internals`**：0.1.5 的 HMR 服务需要它，`dsh web` 要用它启动。
- **su 的坑（工具链）**：`adb shell su -c '...'` 的引号会被远端 shell 二次解析；从 adb shell 调用的
  `su <uid>` 写 app 数据目录会被 SELinux 拒（要嵌在 root shell 里）；toybox 的 `grep` 不支持 `\|` 交替。
- **后台限制**：MIUI 会冻结 Termux；看门狗与电池豁免是必需品，不是优化。

## 五、文档关系（先读这一份）

`dsh-phone` 的历史文档已经攒了四份（运维手册、部署管线 runbook、App 侧宿主问题、以及本份），
再写第五份同类记录没有意义——本份是**索引 + 协议**：

| 文档 | 定位 |
|---|---|
| **ANDROID-GATES.md（本份）** | 关卡总表 + 防复发协议 + 平台事实速查；排查任何 Android 端问题时先看这里 |
| `TROUBLESHOOTING.md` | 按症状检索的详细条目（含诊断过程与技术细节） |
| `UPGRADE-0.1.5.md` | 版本迁移的操作步骤与回滚 |
| Mnemon Documents（`67de0687` / `c8fec054` / `6931b306` / `1af7e033`） | 历史现场记录；其中 1af7e033 与本文同源 |

**规矩**：新踩到的坑先补进本份的关卡表（症状/真因/修法/**机器检查**），再补 `TROUBLESHOOTING.md` 细节；
只写进 Mnemon 记忆不算完成——没有机器检查的教训会再踩第二次。
