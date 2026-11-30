# 真机验收记录

## 环境

| 项 | 值 |
|---|---|
| 日期 | 2026-11-27 |
| 主机 | macOS arm64，Node `v26.13.1` |
| 设备 | `nova 14`（phone） |
| devecocli | `1.3.4`（历史）/ `1.3.12`（2026-11-30 升级复验） |
| HDC | `3.2.0f`（`~/Library/OpenHarmony/Sdk/23/toolchains/hdc`） |
| DSH | `0.2.2-rc.5` |

## 已通过

| 测试 | 结果 |
|---|---|
| `doctor` | `ok: true`，自动发现 devecocli 和 HDC |
| 设备发现 | 识别到 `nova 14`，`status=Connected`、`kind=device`、`deviceType=phone` |
| devecocli 截图 | 成功，`1084×2412`，约 2.9 MB |
| HDC 截图回退 | 成功，`1084×2412`，约 292 KB |
| UI layout | 成功，返回约 113 KB 的 ArkUI 节点树 |
| UI click | 成功点击 `(540, 1500)`，点击后截图仍为桌面 |
| hilog | 成功读取 `E` 级别日志，`--tail 20` |
| DSH 插件工具 | `harmony_device_list`、`harmony_screenshot`、`harmony_ui_layout`、`harmony_ui_click`、`harmony_log` 均成功 |
| `devecocli create` | 成功创建隔离工程 `.dsh-test/DshHarmonySmoke` |
| 工程识别 | `bundleName=com.example.dshharmonysmoke`，product `default`，module `entry` |
| `check arkts` | 3 个文件，`No errors found` |
| `build` | 成功，33 个 hvigor 任务，约 4.7 秒；产物未签名 |
| DSH 插件 `harmony_check_arkts` | 成功，`No errors found in 3 file(s)` |
| DSH 插件 `harmony_build` | 成功，输出包含 `BUILD SUCCESSFUL` |
| DSH Composer 设备条（旧版） | 当时成功加载；2026-11-30 起由右侧设备面板取代 |
| DSH 附加截图 | 成功执行；Composer 出现 `device-*.png` 附件和“移除图片” |
| `run --skip-build` | 预期失败：真机拒绝未签名产物，项目没有 `signingConfigs` |

## 证据

产物位于 `.dsh-test/`（已 gitignore，不进入提交）：

- `.dsh-test/screenshots/device-1795761908983.png`
- `.dsh-test/screenshots/device-1795762007287.png`
- `.dsh-test/dsh-plugin-shot.png`
- `.dsh-test/hdc-auto.jpeg`
- `.dsh-test/hdc-fallback.jpeg`
- `.dsh-test/layout.json`
- `.dsh-test/DshHarmonySmoke/`

## 2026-11-30 修复后复验

| 测试 | 结果 |
|---|---|
| DSH Desktop 插件重载（旧版） | 当时关闭再启用后 Composer 设备条仍存在；后续改为右侧设备面板 |
| `POST /harmony/device/capture` | 成功，`1084×2412`，路径位于 `~/.dsh/plugin-data/dsh-harmony/screenshots/` |
| `GET /harmony/device/image` | 目录内截图返回 200、`image/png`；目录外符号链接返回 404 |
| 进程回收 | 真实 `devecocli` 截图正常完成；超时、取消、忽略 SIGTERM 的进程组回收由 Vitest 覆盖 |

## 2026-11-30 离线优先复验

| 测试 | 结果 |
|---|---|
| HDC 探针 | `state=ready`，自动选择 `~/Library/OpenHarmony/Sdk/23/toolchains/hdc`，版本 `Ver: 3.2.0f` |
| HDC 设备列表 | 成功，保留 `Connected`、USB 连接和名称 |
| HDC 截图 | 成功，`1084×2412`，42,586 bytes，`source=hdc` |
| HDC UI layout | 成功，约 566 KB JSON |
| 离线文档 catalog | 成功，返回 6 个目录 |
| 离线文档 search | `Navigation` 返回 API 参考结果，未启动 devecocli |
| 离线文档 read | 成功读取完整 Markdown |
| 直接 `check arkts` | 成功，3 个文件，`errorCount=0`，`provider=direct` |
| 直接 `hvigor build` | 成功，`BUILD SUCCESSFUL`，`provider=direct`，33 个 hvigor 任务 |
| 直接 `run` | 安装/启动命令由 fake HDC 测试覆盖；真机未签名产物未重新尝试安装 |

## 2026-11-30 devecocli 1.3.12 升级复验

| 测试 | 结果 |
|---|---|
| devecocli | `1.3.12`，路径 `/opt/homebrew/bin/devecocli` |
| 离线文档 | `1.3.12`，13,836 篇文档、22,801 个 segment |
| 文档目录 | 6 个 catalog，资产同步后索引哈希校验通过 |
| 离线文档 search/read | 成功；新 documentId 为 `guides/harmonyos-guides/...` 形式 |
| `devecocli docs read` | 成功读取新版 Navigation 文档 |
| `devecocli device list` | 成功识别 `nova 14` |
| `devecocli ui screenshot` | 成功生成 `.dsh-test/devecocli-1.3.12.png`，约 54 KB |
| `devecocli log` | 成功读取 E 级别日志 |
| `devecocli check arkts` | 3 个文件，`No errors found` |
| `devecocli build` | `BUILD SUCCESSFUL`，42 个任务；产物未签名 |
| 直接 build/check | 成功，provider 均为 `direct` |
| HDC 设备/截图/布局/日志 | 成功；截图 `1084×2412`、42,586 bytes |
| DSH Desktop 插件页 | 显示 `@dsh-harmony/dsh-plugin` “启用中”，组件“运行中”，详情列出 15 个工具 |
| DSH Composer（旧版） | 当时重启后“HarmonyOS 设备”工具条正常出现；已被右侧面板取代 |

## 2026-11-30 右侧设备面板改造

| 测试 | 结果 |
|---|---|
| 会话头入口 | 出现“设备”按钮，ARIA 名称为“打开 HarmonyOS 设备面板” |
| Composer | 原“HarmonyOS 设备”dock 已移除，不再占用输入区上方空间 |
| 右侧栏 | 点击“设备”后打开“HarmonyOS 设备”tab；面板显示 `1 / 1 台可用`、设备名和完整 serial |
| HDC 截图 | 成功，`1084×2412`、42 KB、`source=HDC`，右侧面板内按比例完整预览 |
| 附加到对话 | 成功；Composer 顶部出现 `device-1796010562388.jpeg` 附件和“移除图片” |
| 面板反馈 | 显示“截图已附加到当前对话” |
| 充电保持亮屏 | 设备接入电源且电量 80%；开启开关后显示“已生效 · 充电中 · 80%”，HDC 显示 `OverrideTimeout=2147483647ms` |
| 关闭恢复 | 关闭开关后接口返回 `enabled=false, active=false`，HDC 的 `OverrideTimeout` 消失并恢复原 `Timeout=300000ms` |

## 2026-11-30 设备面板刷新取帧与三按钮复验

| 测试 | 结果 |
|---|---|
| 插件重载 | DSH 插件页关闭再启用 `@dsh-harmony/dsh-plugin` 后，右侧面板加载新 client 和 host 路由 |
| 紧凑布局 | 标题与状态合并为一行，刷新区、设备选择和保持亮屏行收紧；保存/复制/附加固定在底部，预览获得更多竖向空间 |
| 首次取帧 | 面板打开后自动扫描设备并显示 `1084×2412`、约 254 KB、`source=HDC` 的当前画面 |
| 刷新取帧 | 点击右上角刷新后，更新时间从 `12:29:17` 变为 `12:29:32`，预览 Blob 同步更新 |
| 单帧缓存 | 连续刷新后 `screenshots/previews/` 仅保留该设备的一个 `*<serial-hash>.latest.jpeg` 文件，大小约 255 KB |
| 保存 | 打开系统保存面板，确认后下载 `harmony-4UQ9K25429029783-20261130-122932.jpeg` 到 `~/Downloads` |
| 复制 | 面板提示“截图已复制到剪贴板”；系统剪贴板同时包含 `PNGf`、`JPEG picture` 和 `TIFF picture` 等表示 |
| 附加 | Composer 出现同名截图附件和“移除图片”，面板提示“截图已附加到当前对话” |
| 状态清理 | 验收附件已从 Composer 移除，未发送消息 |
| 直接字节回归 | 改为响应直接携带截图字节后再次刷新成功，显示 `12:35:23`、`1084×2412`、约 139 KB、`source=HDC` |
| 保存/复制回归 | 保存文件为 `harmony-4UQ9K25429029783-20261130-123523.jpeg`；复制后系统剪贴板含 `PNGf`、`JPEG picture` 等表示 |
| 缓存上限 | Vitest 构造 10 个旧预览后刷新，最终目录保留 8 个文件并包含当前设备帧 |
| 浮层通知 | 附加截图后，面板底部出现绿点吐司“截图已附加到当前对话”；预览区高度不变，约 2.8 秒后从无障碍树中移除 |

## 2026-11-30 UI/应用/质量扩展 smoke

| 测试 | 结果 |
|---|---|
| `ui find 'text=钱包'` | 成功返回 focused window 中的 `Text` 节点、bounds 和中心点；约 1.4 秒 |
| `ui wait 50` | 成功纯等待约 51 ms |
| `ui wait 'text=钱包'` | 成功等待节点出现并返回节点 |
| `device info` | 成功读取 `nova 14`、`TLR-AL00`、HUAWEI、phone、API 26、OpenHarmony 7.0.0.111 |
| `device app list --filter settings` | 成功返回设置和 settingdata 两条记录 |
| `device app info com.huawei.hmos.settings` | 成功读取版本 `7.0.0.599`、API `260000026`、主 Ability 和模块 |
| `device app foreground` | 当前桌面状态返回 `null`，未误报前台应用 |
| `emulator list` | 成功列出 5 个 stopped 实例 |
| `auth status` | 成功返回 `loggedIn=false`，未执行登录 |
| `create` | 成功创建 31 文件模板工程，bundleName/设备类型/SDK 已写入 |
| 新建工程 `build` | `BUILD SUCCESSFUL`，34 个 hvigor 任务；产物未签名 |
| 新建工程 `check lint --format json` | 成功，返回空 defects `[]` |
| `ui press-key home` | 成功，HDC 返回 `No Error` |
| 新建工程 `check compat` | 直接 apiscan 成功扫描 3 个 ArkTS 文件，找到 6 个受影响 API，约 4.7 秒 |
| 全量 Vitest | 21 个测试文件、113 个用例通过 |

未自动执行：应用启动/停止/安装/卸载/清数据、签名生成、模拟器启动/停止、UI 点击和手势。
这些会在下一步真机验收中按安全目标逐项执行。

## 未覆盖

- 真机 `install` / `run`：需要先配置签名，当前工程没有 `signingConfigs`
- 直接 `run` 的真机安装/启动：需要签名后再验收
- 签名生成：`devecocli auth status` 返回 `Not logged in`，需要华为账号和 AGC 证书/Profile，未擅自执行
- 模拟器启动/停止（`emulator list` 已验证）
- `--apply` / `--hotreload`
- `verify_ui` 多模态验证
- DFX 分析和设计稿转 ArkTS
