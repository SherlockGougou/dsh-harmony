---
name: harmony-device
description: "Use dsh-harmony device, screenshot and UI tools safely on a connected HarmonyOS device or emulator."
---

# HarmonyOS 设备操作

目标：在不绕过权限和设备边界的前提下，完成设备发现、截图、UI 定位和交互。

## 工具

- `harmony_device_list`：优先通过本地 HDC 列出设备序列号、状态、名称和型号。
- `harmony_device_info`：读取型号、品牌、设备类型、API 和系统版本。
- `harmony_emulator`：通过 devecocli 列出、启动或停止模拟器。
- `harmony_config`：查看或设置 HDC、DevEco Studio、SDK 和 devecocli 路径；仅在用户明确给出路径时写入。
- `harmony_screenshot`：优先通过 HDC 截图，失败时回退 devecocli；返回本地路径和尺寸。
- `harmony_ui_layout`：读取当前屏幕的 ArkUI 节点树；默认只包含屏幕可见节点。
- `harmony_ui_find`、`harmony_ui_wait`：用 selector 查找或等待节点，支持 text/key/description/id/type 和 `=`, `*=`, `^=`, `$=`, `/=`。
- `harmony_ui_click`、`harmony_ui_text`：按坐标、`id` 或 selector 点击和输入。
- `harmony_ui_gesture`：双击、长按、滑动、拖拽、惯性滑动和方向滑动。
- `harmony_ui_key`：输入 1..3 个系统/硬件按键。
- `harmony_log`：读取 hilog 或崩溃日志。
- `harmony_app_list`、`harmony_app_info`、`harmony_app_control`：查询应用元数据、启动/停止/安装/卸载、清缓存或数据。

## 规则

1. 多设备时必须显式传 `device`；只有一个设备时可以省略。
2. 截图和 UI 操作前先用 `harmony_device_list` 确认目标设备，不要猜序列号。
3. 不要通过 bash 直接调用 `hdc`。`hdc` 的设备选择、bundle 和路径边界由工具层负责。
4. 优先用 `harmony_ui_find`/`harmony_ui_wait` + selector 定位，再用 `harmony_ui_click`/`harmony_ui_text`；不要先靠截图猜坐标。
5. 设备端临时文件只放在 `/data/local/tmp/`，完成后清理。
6. 设备未授权、离线或没有模拟器时，明确报告状态，不要反复重试。
7. `Connected`/`Offline`/`Unauthorized` 是不同状态；未经授权不能在未授权设备上截图或点击。
8. `uninstall`、`clearcache`、`cleardata`、签名生成等有副作用能力必须先得到用户明确授权；应用包安装路径必须位于工程内。

## UI Selector

- 默认在 focused WindowScene 内查找；需要系统窗口时显式传 `window`。
- 可组合属性：`text=设置,type=Button`、`text*=应用`、`id=nav_main`、`clickable=true`。
- `find` 默认 3000 ms 轮询；`wait` 可等待出现或消失。
- 选择器找不到时，先滚动、重新读取布局或确认页面状态；不要无限重试。

## 截图

截图优先使用工具返回的绝对路径。不要把设备端路径当成主机路径，也不要在未确认设备的情况下覆盖用户文件。

## 失败处理

- `NO_DEVICE`：提示用户连接设备或启动模拟器。
- `UNAUTHORIZED`：提示在设备上解锁并允许 USB 调试，然后重新插拔；必要时执行 `hdc kill -r`。
- `EXECUTABLE_NOT_FOUND`：说明 HDC 随 HarmonyOS SDK 提供，提示安装 DevEco Studio/Command Line Tools，并运行 `dsh-harmony config set hdc <path>` 或设置 `HDC_PATH`。
- 命令超时：报告超时命令，不要静默重试。
