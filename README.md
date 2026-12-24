# DSH Phone

在安卓手机的 Termux 里运行 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。应用负责安装、登录本机 Web 界面和维护核心版本。配套插件提供 [28 个安卓工具](plugin/README.md)，包括截图、读取界面、输入文字、启动应用和查看设备状态。模型请求仍需联网，会把请求内容发给配置的模型服务。

[安装与升级](docs/INSTALL.md) · [常见问题](docs/TROUBLESHOOTING.md) · [架构](docs/ARCHITECTURE.md) · [兼容性验证](docs/ANDROID-GATES.md) · [English](README.en.md)

## 选择安装包

本分支为 **v0.3.4 候选构建**。首装基线为 DSH `0.3.0-rc.4`。已在小米 17 Pro（Android 17）验证中文输入、模型调用安卓工具和真实命令回传。锁屏后仍可能遇到系统冻结，详见[排障手册](docs/TROUBLESHOOTING.md)。[已发布版本](https://github.com/railgun0325/dsh-phone/releases)与本分支的功能可能不同。

| 安装包 | 使用场景 | 授权方式 |
|---|---|---|
| `dsh-phone-shizuku-preview-*.apk` | 手机已有不同签名的旧版，想保留原应用试用 | 单独授权 Shizuku，单独使用网页和控制端口 |
| `dsh-phone-shizuku-v*.apk` | 未 Root 的 ARM64 手机，建议 Android 11 及以上 | [Shizuku 无线调试](https://shizuku.rikka.app/guide/setup/)，重启后需再次启动 |
| `dsh-phone-root-*.apk` | 已 Root 的 ARM64 设备 | 需要可用的 su 与超级用户授权 |

预览版和 0.2 版可并排安装。**所有 0.3 版本共用一套 Termux 运行环境和密钥**，请选择一个版本管理服务。预览版保留旧版的开机脚本。请勿卸载 Termux 或清除它的数据。

## 开始使用

1. 安装对应 APK。免 Root 版需先启动 Shizuku，按手机提示完成配对并授权 DSH Phone。已有 Termux 时先打开一次，等命令提示符出现。
2. 粘贴自己的 DeepSeek API Key，点「一键部署」。若 Termux 已保存密钥，可留空。首次安装需要下载 npm 依赖并编译安卓组件，请保持屏幕亮起并连接网络。
3. 部署成功后自动进入 DSH。打开左侧栏，点底部「手机管理」可检查更新、更新核心、回退或重新部署。模型调用可能产生费用，部署验证只读取本机接口。

升级自 0.2 时需执行一次部署。新版把会话和设置放在 `~/.dsh-phone/data`，保留原来的 `~/.dsh`，不会自动导入旧会话。更新核心先试启动新版本，再切换服务。回退仅恢复上一份程序和插件，共用现有数据。应用本身及 Android 兼容代码的更新仍需更换 APK。

## 在手机上操作

新会话点「标准模式」旁的下拉箭头，选择 **手机模式**。适合跨应用查看和操作。写代码仍用标准模式，只想对话可用聊天模式。原有会话和默认模式保持不变。

可以试试「打开显示设置，查看当前刷新率和可选档位，别修改任何选项，最后回到 DSH」。手机模式优先读界面层级，按元素边界点击，再观察操作结果。它能调用系统命令，提示词无法替代权限隔离。请勿把敏感信息交给模型。

- 从左右边缘返回，先收起键盘、弹层或侧栏，再从轨迹回到对话。对话页返回新会话，首页返回后台。
- 「手机管理」和「刷新」在左侧栏底部。Shizuku 版也可以点桥服务通知进入管理页。旧版升级后点一次「重新部署」载入新插件，密钥可留空。
- 普通应用的查看、点击、滑动和输入通常用 Shizuku 就够了。它在本项目中以 shell 身份执行，访问其他应用私有文件、调整受保护系统设置会受限。Root 的权限更高，仍受系统策略和安全界面约束。

## 外出时能用吗

系统操作需要 Shizuku 服务持续运行，管理界面可以关闭。启动后插件通过手机回环地址调用服务，日常使用无需电脑常连。离开 Wi-Fi 后，只要服务仍在、移动数据可访问模型接口，就可以继续聊天和操作手机。完全断网时无法请求在线模型。

重启手机或 Shizuku 被系统结束后，要先连接可用的 Wi-Fi 通过无线调试启动，或通过 USB 连接已授权的电脑启动。如果 DSH 还在运行，应用会尝试重新打开已有网页会话。该状态下依赖 Shizuku 的系统工具仍然不可用。

## 权限与隐私

- Shizuku 提供系统 shell 能力。Root 版还可运行超级用户命令。只加载可信插件，核实可能改动手机或发送信息的工具调用。
- 相机、麦克风、定位等由用户按需授权给 Termux:API。中文输入可能覆盖系统剪贴板。截图、照片和录音默认保存在 Termux 的 `~/dsh-shots/`。
- 密钥保存在 Termux 的 `~/.dsh-api-key`。本地网页仍需登录。不要分享启动日志、带令牌的链接或控制令牌。Termux 内能读取这些文件的程序拥有对应权限。

## 从源码构建

macOS 或 Linux 需准备 JDK 17、Android SDK 34、Build Tools 34.0.0、Python 3、Node.js 24、curl 和 Bash。设置 `JAVA_HOME`、`ANDROID_SDK_ROOT`，在仓库根目录执行以下命令。

```bash
bash tools/fetch-assets.sh
bash tools/preflight.sh
DSH_PREVIEW=1 bash tools/build-apk.sh shizuku
bash tools/build-apk.sh shizuku
bash tools/build-apk.sh root
python3 tools/verify-apk.py out-release/*v0.3.4.apk
```

产物在 `out-release/`。构建器校验第三方文件的 SHA-256、APK 签名及脚本和插件内容。签名默认使用本地 `apk/debug.keystore`，不存在时创建。可以通过 `ANDROID_KEYSTORE` 指向兼容的历史签名库。妥善保存签名库，避免提交到 Git 或作为 CI 产物上传。Windows 的两个标准版脚本位于 `app/{root,shizuku}/build-apk.ps1`。

## 第三方项目

本仓库代码采用 [MIT](LICENSE)。内置的 [Termux](https://github.com/termux/termux-app)、[Termux:API](https://github.com/termux/termux-api) 和 [Termux:Boot](https://github.com/termux/termux-boot) 使用 GPL-3.0。[Shizuku](https://github.com/RikkaApps/Shizuku) 及其 API 使用 Apache-2.0。DSH 由手机从 npm 安装。具体资源版本和散列值见 [下载脚本](tools/fetch-assets.sh)。
