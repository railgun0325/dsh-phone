# DSH Phone

**在安卓手机上运行 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，用一句话让助手查看界面、操作应用，再核对结果。** 免 Root 设备可通过 Shizuku 使用，已 Root 的设备也有独立安装包。

[下载 v0.4.0](https://github.com/railgun0325/dsh-phone/releases/tag/v0.4.0) · [安装与升级](docs/INSTALL.md) · [常见问题](docs/TROUBLESHOOTING.md) · [English](README.en.md)

<p align="center">
  <img width="30%" src="docs/images/phone.png" alt="输入框和手机模式">
  <img width="30%" src="docs/images/modes.png" alt="在新会话选择模式">
  <img width="30%" src="docs/images/drawer.png" alt="左侧栏底部的手机管理和刷新">
</p>

> 打开显示设置，看看我的手机现在用多少 Hz，还有哪些档位可以选。不要改设置，查完回到这里。

这是在小米 17 Pro 上实际跑过的任务。助手滚动到「屏幕刷新率」，进入子页，展开选择器，读出当前的 120 Hz 和可选的 60 Hz、120 Hz，最后返回 DSH。不同手机的菜单名称与结果会有差异。

## 下载哪个 APK？

适用于 ARM64 手机。如果已经安装过，请继续选择原来的版本类型。APK 名称中的版本号是 DSH Phone 的版本，手机里的 DSH 核心可以单独更新。

| 你的设备 | 直接下载 | 如何选择 |
| --- | --- | --- |
| 没有 Root | [Shizuku 版](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-shizuku-v0.4.0.apk) | 大多数用户从这里开始，建议 Android 11 及以上 |
| 旧版签名不同，或桌面图标叫「DSH Phone 预览」 | [Shizuku 并行版](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-shizuku-preview-v0.4.0.apk) | 单独的应用包名，可保留旧图标。与标准版共用 Termux 数据 |
| 已有可用的 su | [Root 版](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-root-v0.4.0.apk) | 需要超级用户授权 |

[核对 SHA-256](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/SHA256SUMS-v0.4.0.txt) · [查看全部发行版本](https://github.com/railgun0325/dsh-phone/releases)

## 第一次运行

1. **准备权限。** 免 Root 设备按 [Shizuku 指南](https://shizuku.rikka.app/zh-hans/guide/setup/) 启动服务。若手机已有 Termux，先打开一次，等待初始化完成。
2. **部署到手机。** 打开 DSH Phone，填入自己的 DeepSeek API Key，点「一键部署」。按提示确认组件安装和授权。首次部署需要联网下载依赖，可能用时数分钟。
3. **开始使用。** 在输入框上方点「标准模式」选择「手机模式」，试试上面的只读任务。之后冷启动直接进入输入页。从其他应用切回来会保留当前页面。

日常聊天选「聊天模式」，写代码和处理工作区文件用「标准模式」。手机模式配有 [28 个安卓工具](plugin/README.md)，优先读取界面文字和控件状态，必要时使用截图。应用权限、系统版本和安全窗口会限制实际操作。

「手机模式」也能读写、编辑和搜索工作区文件。小米 17 Pro 和 13 Pro 在复测中都完成了八项工作区任务，包括执行 Node 和查看 Git 变更，全程只需 Termux 应用权限。Root 版的插件系统通道默认关闭，需到「手机管理」手动限时开启。[查看两台手机的实测结果与权限差异](docs/ANDROID-GATES.md#两台手机复测)

## 日常使用

**怎么返回？** 从屏幕任一侧滑动，先收键盘、弹层或侧栏。从轨迹页返回对话，再返回新会话页。首页返回会把应用放到后台。

**出门后能用吗？** Shizuku 服务启动后，管理界面可以关闭。实测离开 Wi-Fi 后可通过移动数据继续调用模型和手机工具。重启手机或服务被结束后，需要重新启动 Shizuku。完全离线时无法请求在线模型。

**切到其他应用后工具超时怎么办？** 先回到 DSH 核对上一步是否完成，再检查「手机管理」中的后台设置。Shizuku 预览版和标准版的电池优化设置相互独立。[后台排障步骤](docs/TROUBLESHOOTING.md#切到其他应用以后操作超时)

**怎么用语音输入？** 从 0.4.1 起，在「插件」里启用语音输入，再点输入框旁的麦克风。首次使用需要给当前 DSH Phone 应用录音权限。选用 DeepSeek 在线识别时，点方块结束录音并上传转写，点 × 取消。转写结果先进入草稿，确认后再发送。[语音输入与插件安装](docs/INSTALL.md#语音输入和插件)

**在哪里更新？** 打开左侧栏底部的「手机管理」。用「检查更新」查看 DSH 核心版本，确认后再更新。若新核心不适用，可回退到保留的上一份程序。应用本身通过 APK 更新。

**旧版数据会怎样？** 从 0.3.x 同包名、同签名覆盖升级时，保留工作区和会话，启动时同步手机工具。从 0.2.x 迁移需要重新部署，旧目录会保留，历史会话不会自动导入。[查看迁移细节](docs/INSTALL.md#升级已有安装)

## 权限和数据

- DSH 服务运行在手机的 Termux 中。对话和工具结果可能发给配置的模型服务，API 调用可能产生费用。请避免在含有验证码、付款信息或私人消息的页面上测试。
- Shizuku 在本项目中以 Android shell 身份执行命令，Root 版可使用更高权限。只安装可信插件。发送、删除、安装和更改权限等操作请核对目标。手机模式的提示词无法代替系统权限控制。
- 中文或指定粘贴输入会覆盖剪贴板。手机工具拍摄的照片、录音及截图默认存放在 Termux 的 `~/dsh-shots/`。输入框的在线语音由所选识别服务处理。请勿公开密钥、登录链接和原始运行日志。

## 开发与验证

[运行架构](docs/ARCHITECTURE.md) · [真机与自动化验证](docs/ANDROID-GATES.md) · [贡献指南](docs/CONTRIBUTING.md) · [报告问题](https://github.com/railgun0325/dsh-phone/issues)

<details>
<summary>从源码构建 APK</summary>

macOS 或 Linux 需准备 JDK 17、Android SDK 34、Build Tools 34.0.0、Python 3、Node.js 24、curl 和 Bash。设置 `JAVA_HOME`、`ANDROID_SDK_ROOT`，在仓库根目录执行以下命令。

```bash
bash tools/fetch-assets.sh
bash tools/preflight.sh
DSH_PREVIEW=1 bash tools/build-apk.sh shizuku
bash tools/build-apk.sh shizuku
bash tools/build-apk.sh root
python3 tools/verify-apk.py out-release/*v0.4.0.apk
```

产物在 `out-release/`。构建器校验第三方文件的 SHA-256、APK 签名及脚本和插件内容。签名默认使用本地 `apk/debug.keystore`，不存在时创建。可以通过 `ANDROID_KEYSTORE` 指向兼容的历史签名库。妥善保存签名库，避免提交到 Git 或作为 CI 产物上传。Windows 的两个标准版脚本位于 `app/{root,shizuku}/build-apk.ps1`。

</details>

## 第三方项目

本仓库代码采用 [MIT](LICENSE)。内置的 [Termux](https://github.com/termux/termux-app)、[Termux:API](https://github.com/termux/termux-api) 和 [Termux:Boot](https://github.com/termux/termux-boot) 使用 GPL-3.0。[Shizuku](https://github.com/RikkaApps/Shizuku) 及其 API 使用 Apache-2.0。DSH 由手机从 npm 安装。具体资源版本和散列值见 [下载脚本](tools/fetch-assets.sh)。
