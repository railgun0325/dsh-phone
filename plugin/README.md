# dsh-android-control

DSH Phone 0.4 的安卓控制和移动布局插件。选择「手机模式」后可使用以下 28 个工具。

## 如何完成一次界面操作

1. 用 `android_current_app` 确认前台和起点包名。
2. 调用 `android_ui_dump` 并设置 `compact=true`，从 `rows` 中查找控件标题、状态和坐标。需要资源 ID 时读取原始 XML。
3. 点击当前边界中心，等待页面稳定，再读取新状态。分页位置只对应当前画面。
4. 返回原应用时，使用起点包名调用 `android_open_app`，再确认前台。不要从命令退出码推断任务已完成。

输入英文时，拼音键盘可能自动转换模拟按键。允许覆盖剪贴板时可选 `paste=true`。中文和多行文本默认使用粘贴。提交前务必核对输入框。

## 工具

### 屏幕与 UI（13 个）

| 工具 | 说明 |
|---|---|
| android_shell | 0.4.2 起默认在会话目录用 Termux 执行，明确指定 root=true 时使用 Shizuku 或 su |
| android_screenshot | 检查 PNG 完整性并保存至 Termux 的 ~/dsh-shots/ |
| android_tap / android_swipe | 按坐标点击 / 滑动 |
| android_text / android_keyevent | 输入文本 / 按键事件（home/back/音量…） |
| android_open_app / android_current_app | 按包名启动应用 / 查前台应用 |
| android_ui_dump | uiautomator 界面层级 XML（找元素坐标） |
| android_install_apk / android_list_packages | 装 APK / 列包名 |
| android_wake_unlock | 点亮并上滑，安全锁屏仍需本人解锁 |
| android_clipboard | 系统剪贴板读写（termux-api） |

### 硬件工具（15 个）

| 工具 | 说明 | 输出位置 |
|---|---|---|
| android_status | 电量/充电/温度 + 亮度 + 音量 + 亮灭屏/锁屏 + 网络摘要 | - |
| android_sensor_list | 传感器名/类型清单（termux-sensor -l） | - |
| android_sensor_read | 单传感器短采样（默认 2s、上限 10s、-n 次数，JSON 截断） | - |
| android_camera_photo | 后摄拍照（失败重试一次；Legacy Camera 机型可能低分辨率） | ~/dsh-shots/photo-*.jpg |
| android_mic_record | 麦克风录音（默认 5s、上限 60s；锁屏/后台可能静音） | ~/dsh-shots/rec-*.m4a |
| android_speak | 系统 TTS 朗读（中文用系统 TTS 引擎） | - |
| android_play_media | media player play / stop / info | - |
| android_volume | 音量读写（读全流；单流读取由插件过滤，写入走 termux-volume） | - |
| android_location | 一次定位（先读缓存 last-known，再 gps→network 单次；Android 14+ 冷定位受 Termux:API 限制，失败返回开关诊断） | - |
| android_brightness | 亮度读写（写时强制手动亮度模式；root=su / Shizuku=shell 桥） | - |
| android_wakelock | Termux 应用 TermuxService wakelock 获取 / 释放（长任务基础件） | - |
| android_screen_off | 通过睡眠键灭屏，避免切换电源键误唤醒 | - |
| android_vibrate | 震动（默认 1s、上限 5s） | - |
| android_notify | 通知（标题/内容，预留按钮动作——按钮动作是 Termux 内 shell，务必简单安全） | - |
| android_confirm_dialog | 显示确认对话框，由调用者检查是否明确同意 | - |

## 通道与权限

- 免 Root 版通过 Shizuku 执行系统操作。标准版桥接端口为 36527，预览版为 36528。桥仅监听 127.0.0.1，使用每个应用单独生成的令牌。令牌失效时回管理页重新部署。
- `android_shell` 的默认值从 0.4.2 起变为 `root=false`。旧脚本若需要系统身份，需审查后显式指定 `root=true`。专用的截图、点击、按键等工具仍走系统通道。Termux:API 的相机、录音、定位和通知需要单独授权。
- Root 版的插件只在「手机管理」开启的 30 分钟内发起 su 调用。停止不终止运行中的命令。此开关不能限制其他插件或同一 Termux 身份下的程序，撤权请使用超级用户管理器。
- 工作区命令以 Termux 的应用身份运行，可访问该应用的数据。普通 shell 子进程不再自动继承宿主的 DeepSeek 密钥环境变量。对不可信项目应先审查代码和依赖。
- 中文等非 ASCII 输入会覆盖剪贴板并发送粘贴键。粘贴能否生效取决于前台输入框，请核对实际结果。单次桥接命令上限 64 KiB，标准输出与错误合计上限 16 MiB。
- 通知按钮可执行 Termux 命令。确认框是可调用的工具，无法强制其他工具在运行前询问。仅在可信环境使用具有系统操作权限的插件。
- 客户端扩展复用 DSH 移动布局，调整输入区和横屏滚动，处理返回键关闭弹层或面板。网页没有直接调用原生 shell 的 JavaScript 接口。

参见[运行结构](../docs/ARCHITECTURE.md)和[排障手册](../docs/TROUBLESHOOTING.md)。
