# DSH Phone 0.4 运行结构

## 一次启动

1. `WizardActivity` 管理部署、版本维护和状态。两个版本通过 `PhoneActivity` 共用文件传输和维护流程。资源由 `scripts/payload.txt` 及四个插件文件组成。安装脚本按字节数读取标准输入，避免远端管道没有及时关闭。
2. Shizuku 版先确认 Binder、授权和实际执行身份。在可调试的 Termux 上用 `run-as`，否则通过官方 RUN_COMMAND 和一次性结果回调运行。Root 版用 su 安装依赖，再切到 Termux 的 UID。两版的 DSH 服务均在 Termux 身份下运行。
3. `phone.sh` 设置 Termux 环境并按需补齐系统依赖。`flock` 串行化核心维护。密钥和桥令牌经标准输入交给 `manager.mjs`，不作为命令参数。
4. DSH Web 仅监听回环地址。标准版的 Web 和 Shizuku 端口为 3080 和 36527，预览版为 3081 和 36528。应用使用启动令牌向本机服务换取签名 Cookie，并在 WebView 中打开干净的首页 URL。网页沿用上游响应式布局，客户端插件调整输入区和返回操作。
5. DSH 使用 `cordis.patch.yml` 加载 `dsh-android-control`，保留上游登录及权限策略。安卓系统操作交给 Shizuku 或 su。Termux 命令与 Termux:API 使用应用身份。控制端只接受带令牌的 POST，支持 UTF-8 正文和旧的短 ASCII 命令头。

## 手机界面和会话预设

- APK 内的 `scripts/cordis.patch.yml` 在上游模式之外注册 `phone`。使用 DSH 自带的 persona、工具注册表和上下文压缩。工具列表包含 28 个安卓工具、读图和询问用户。模式可调用 shell，提示词不构成系统权限边界。
- `android_ui_dump` 默认保留原始 XML。选择 `compact=true` 时返回 `rows`，保留边界、文字、选择状态和焦点，并隐藏标为密码的节点内容。分页位置针对本次输出，页面变化后要从头读取。精简模式无法保证其他隐私字段被遮盖。
- 客户端通过上游侧栏插槽显示手机管理和刷新。WebView 只接受来自本机主文档、带用户手势的管理、刷新和请求重启操作。重启需在原生弹窗确认。系统返回事件先交给页面处理，录音时点取消，诊断页打开时先关闭面板。
- 语音输入使用 WebView 的音频采集接口。应用同时声明录音和音频设备设置权限，在当前本机页面请求单独的音频采集时才申请运行时录音授权。跳转或退出会取消尚未完成的授权请求。第三方插件与 DSH 页面可能共享来源，请只安装信任的代码。
- 冷启动只建立连接页和 WebView。通过一次性 URL 片段请求上游工作区打开输入框，已有空白会话和草稿可以复用。管理页由侧栏单独打开。回前台时若本机服务无响应，等待窗口获得焦点后启动恢复流程。

## 版本和数据

| Termux 路径 | 内容 |
|---|---|
| `~/.dsh-api-key` | 密钥，更新时默认沿用，成功切换后才保存新值 |
| `~/.dsh-phone/cores/<版本>` | 按确切版本隔离的 npm 安装和安卓原生组件 |
| `~/.dsh-phone/releases/<标识>` | 启动器、插件、后端、桥令牌和指向核心依赖的链接 |
| `~/.dsh-phone/current`、`previous` | 当前和上一次可用的部署 |
| `~/.dsh-phone/data` | 从 0.3 起各版本共用的 DSH_HOME，旧版的 `~/.dsh` 保留 |
| `~/.dsh-phone/tools/pnpm-<版本>` | DSH 插件管理器首次调用时安装的 pnpm，不修改全局命令 |
| `~/.dsh-phone/web.log`、`pid` | 私有启动日志和受管服务进程号，日志内含登录令牌 |
| `~/dsh-shots` | 截图、拍照与录音 |

## 插件和服务重启

Android 端在启动时通过 `--import` 加载 `android-plugins.mjs`。针对已知的 Inspector Worker 启动代码，保留 Node 内部模块访问参数，避免改写共享的核心文件。受管进程的 PATH 优先使用当前部署的 `bin/pnpm`。启动器直接调用 Termux 的 Bash 和 Node，避开桌面环境的 `/usr/bin/env` 路径。

插件市场可以通过 `window.__dshHostShell.restart` 委托宿主重启。客户端只提供固定导航入口。确认后，应用通过 `phone.sh restart` 获取维护锁，检查桥接归属、进程命令行和会话空闲状态，然后重新启动同一份部署。这样管理器会同步记录新的进程号和登录信息。没有受管进程时，先用「重新连接」恢复服务。

## 更新过程

首次部署选择 `scripts/manager.mjs` 中的 `initialVersion`。检查或更新时解析 npm 的 latest，使用确定版本号安装。上游依赖禁用自动安装脚本，Android 适配由 `android-runtime.mjs` 限定在候选目录内。

- 检查 Node 引擎要求。针对 Android 缺失的预编译组件，用上游源码构建文件锁和 node-pty，加载匹配版本的 sharp WASM。测试独占锁竞争及 PNG 编码。
- 对会话与附件发布使用排他复制并同步文件，限定附件目录同步范围。此方式保留已有文件，但不具备硬链接的原子可见性。补丁定位不唯一时停止更新。
- 候选服务用空密钥、临时配置和随机端口启动。校验登录响应、签名 Cookie、会话列表以及插件是否处于 active 状态。支持手机模式的版本还会在临时工作区创建会话，核对返回的预设标识。免 Root 部署还会通过实际桥接请求核对 UID。
- APK 的版本名或构建号变化时，用 `sync` 同步插件和管理脚本。只复用当前核心，校验应用类型和桥接归属，不调用 npm。手动回退后记住当前 APK 构建，避免下次启动撤销回退。
- 切换前向当前服务请求会话列表。如果存在运行中的会话或无法确认状态，停止切换。检查和实际切换之间存在短暂时间差，维护期间请勿提交新任务。
- 试启动通过后，仅停止 PID 和命令行都匹配的受管进程。正式启动失败时尝试恢复原服务和插件。成功后切换链接并保留上一份程序。手动回退复用相同的检测路径，不回滚会话数据、Termux 系统包或 APK。

## 开发验证

`bash tools/preflight.sh` 离线执行脚本、构建一致性和回归检查。未配置真实 DSH 依赖时，会跳过需要 SDK 的测试。运行完整测试可在临时目录安装固定版本，避免更改本机正在使用的 DSH。

```bash
set -e
prefix=$(mktemp -d)
trap 'rm -rf "$prefix"' EXIT
version=$(node --input-type=module -e "import {initialVersion} from './scripts/manager.mjs'; console.log(initialVersion)")
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund --save-exact "@deepseek-ai/dsh@$version"
DSH_MODULES="$prefix/node_modules" DSH_TOOLS_DIR="$prefix/node_modules/@deepseek-ai/dsh-tools" bash tools/preflight.sh
```

CI 使用同一基线。真实 SDK 负责校验输入和调度，Java 测试只模拟 Android 权限常量和 Shizuku Binder。模拟的命令与版本切换测试不代表真机授权或网络已通过。旧 `setup-*.sh`、`patch-dsh*.mjs` 和 `tools/phone-probes` 仅用于查阅历史版本，不在 0.3 安装包内。
