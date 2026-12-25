# DSH Phone

Run [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) on an Android phone. The assistant can inspect a screen, navigate apps and check what changed. Shizuku supports phones without root. A separate build supports devices with su.

[中文](README.md) · [Download v0.4.0](https://github.com/railgun0325/dsh-phone/releases/tag/v0.4.0) · [Checksums](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/SHA256SUMS-v0.4.0.txt)

<p align="center">
  <img width="30%" src="docs/images/phone.png" alt="Phone mode in the composer">
  <img width="30%" src="docs/images/modes.png" alt="Session modes">
  <img width="30%" src="docs/images/drawer.png" alt="Phone controls at the bottom of the sidebar">
</p>

## Choose a build

All three APKs target ARM64. When upgrading, keep the same package and signing certificate.

| Build | When to use it |
| --- | --- |
| [Shizuku](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-shizuku-v0.4.0.apk) | Most phones without root. Android 11 or later is recommended for wireless debugging. |
| [Shizuku preview](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-shizuku-preview-v0.4.0.apk) | You have an older build with a different signature, or already use the preview. It has a separate app ID but shares Termux data. |
| [Root](https://github.com/railgun0325/dsh-phone/releases/download/v0.4.0/dsh-phone-root-v0.4.0.apk) | You already have working su and want to grant superuser permissions. |

## Get started

1. On a phone without root, [start Shizuku](https://shizuku.rikka.app/guide/setup/). If Termux is already installed, open it once and let it initialize. Termux and its add-ons must come from a compatible signing source.
2. Open DSH Phone, enter your DeepSeek API key and tap **一键部署**. Confirm the requested components and permissions. The initial download and setup can take several minutes.
3. Choose **手机模式** above the input field. Try “Open Display settings, check the refresh rate and available options, then return here without changing anything.”

After setup, a cold launch opens the composer. Back dismisses the active keyboard, menu or sidebar before leaving the conversation. Open **手机管理** at the bottom of the left sidebar for connection repair, core updates and rollback.

## Updates and data

- Starting in 0.4.1, enable voice input in Plugins and tap the microphone in the composer. Grant microphone access to the installed DSH Phone app. With DeepSeek selected, stopping the recording sends audio for online transcription. Tap × to cancel. Review the draft before sending it.
- Starting in 0.4.2, Phone mode supports workspace search and editing. General shell commands run as Termux by default. In the Root build, the plugin's system channel requires a manual 30-minute session in Phone management. The superuser manager controls actual Termux permissions. [Test coverage and limits](docs/ANDROID-GATES.md#手机能做多少电脑上的工作)
- The [plugin guide](docs/INSTALL.md#语音输入和插件) covers the market, memory and context statistics. Android and desktop use separate profiles. Install trusted plugins only. Desktop binaries and OS integrations may be unavailable in Termux.
- Upgrades from 0.3.x reuse the existing core and attempt to sync phone tools on launch. From 0.2.x, run setup once. The old profile in `~/.dsh` stays in place. Sessions are not imported automatically.
- The managed profile lives in `~/.dsh-phone/data`. All current builds use the same Termux installation and key. Choose one to manage the service. Do not clear Termux data to fix a signature conflict.
- The host runs on your phone. Model requests require a connection and can incur fees. Mobile data works while Shizuku stays active. After reboot, start Shizuku again. Some Android builds may suspend Termux when locked.
- The model may receive screen content and tool results. Paste input replaces the clipboard. Only grant shell or root access to trusted software. Keep API keys, login URLs and logs private.

See the Chinese [installation guide](docs/INSTALL.md), [device checks](docs/ANDROID-GATES.md), [architecture](docs/ARCHITECTURE.md) and [tool reference](plugin/README.md). Project code is [MIT licensed](LICENSE). Bundled components retain their [upstream licenses](README.md#第三方项目).
