# DSH Phone

[中文说明](README.md) · [Install and upgrade](docs/INSTALL.md) · [Tool reference](plugin/README.md) · [Compatibility checks](docs/ANDROID-GATES.md)

Run [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) in Termux and open its authenticated local UI in an Android WebView. The companion plugin provides 28 Android tools. Model requests still use the configured online provider and may incur charges.

This branch builds **v0.3.4** with DSH `0.3.0-rc.4` as its first-install baseline. A Xiaomi 17 Pro running Android 17 completed a real model turn with an Android shell tool call. HyperOS can still suspend the app when the screen locks. Published [releases](https://github.com/railgun0325/dsh-phone/releases) may differ.

## Choose a build

- **Shizuku preview** can coexist with a differently signed 0.2 APK. It uses separate web and control ports and leaves the old startup script alone.
- **Shizuku** targets unrooted ARM64 phones. Start [Shizuku](https://shizuku.rikka.app/guide/setup/) through wireless debugging on Android 11 or newer, authorize DSH Phone and restart Shizuku after a reboot.
- **Root** requires a working su installation. System tools may gain full root privileges.

Open Termux once to finish initialization. Enter your DeepSeek API key or leave it blank to reuse the saved key in Termux. Tap **一键部署** to deploy. Keep the phone online while dependencies download and compile. On distributions without run-as, follow the [Termux RUN_COMMAND guide](https://github.com/termux/termux-app/wiki/RUN_COMMAND-Intent). Only authorize trusted apps. Grant camera, microphone or location access to Termux:API as needed.

Choose **手机模式** in a new session for Android tasks. Back closes the keyboard, menus and drawers before leaving a conversation. Use **手机管理** at the bottom of the left sidebar to check for core updates, update, roll back or redeploy. Updates first launch a disposable profile and check authentication, the session API and plugin activation. Rollback switches the managed program and plugin, leaving data in place. Version 0.3 uses `~/.dsh-phone/data` and leaves old sessions in `~/.dsh`. All 0.3 builds share one managed installation and `~/.dsh-api-key`. Use one at a time. Never share raw web logs or launch URLs.

## Build

Use Bash, JDK 17, Android platform 34, Build Tools 34.0.0, Python 3, Node 24 and curl. Set `JAVA_HOME` and `ANDROID_SDK_ROOT`.

```bash
bash tools/fetch-assets.sh
bash tools/preflight.sh
DSH_PREVIEW=1 bash tools/build-apk.sh shizuku
bash tools/build-apk.sh shizuku
bash tools/build-apk.sh root
```

APKs are in `out-release/`. Keep your local `apk/debug.keystore` private and stable for future upgrades. The project uses the [MIT license](LICENSE). See the [dependency list](README.md#第三方项目) for bundled components and licenses.
