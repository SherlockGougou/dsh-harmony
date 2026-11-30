# Changelog

## Unreleased

### 能力扩展

- 新增 UI selector 解析、focused-window 布局过滤、`harmony_ui_find`/`harmony_ui_wait`。
- `harmony_ui_click`、`harmony_ui_text` 支持 `id`/selector；新增双击、长按、滑动、拖拽、惯性滑动、方向滑动和按键。
- 新增 `harmony_device_info`、`harmony_app_list/info/control`：设备详情、应用启动/停止/安装/卸载/缓存/数据。
- 新增 `harmony_emulator`（list/start/stop）、`harmony_auth_status` 和受限 `harmony_signature_generate`。
- `harmony_build`/`harmony_run` 透传 signing、debug-line、hotreload 和 hotreload-apply 参数。
- 新增直接 DevEco CodeLinter/API compat 检查：`harmony_check_lint`、`harmony_check_compat`。
- 新增 `harmony_create`，从内置模板创建工程并补齐基础图标资源。
- docs read/catalog 补齐 devecocli fallback。
- 开源发布边界：`docs.zip` / `index.zip` 依据上游 npm 包的 MIT 声明随 Release 分发；保留上游 LICENSE、`THIRD-PARTY-LICENSES` 和 SHA-256 来源清单。

### 界面

- 设备 UI 从 Composer 上方 dock 改为 DSH 右侧栏 `sidebar.right.pane.tab`；会话头“设备”按钮直接打开面板，再次点击聚焦现有 tab。
- 面板压缩标题、设备选择、保持亮屏和大图区域间距；`keepMounted: true` 保留当前画面。
- 右上角刷新改为重新扫描设备并抓取一帧最新画面，预览显示抓取时间、尺寸、大小和来源。
- 底部改为“保存 / 复制 / 附加”：保存通过系统面板写入带时间戳的图片，复制写入图片剪贴板，附加进入当前 Composer。
- 保存、复制、附加等成功提示改为浮层吐司，约 2.8 秒自动消失，不再占用预览区下方高度。
- 新增 `/harmony/device/preview`：每台设备只保留一帧 `*.latest.png|jpeg`，整个预览目录最多 8 帧；响应直接返回本次截图字节，避免并发刷新错配画面。客户端替换或卸载时释放旧 Blob/Object URL，避免刷新导致截图缓存无限增长。
- 新增“充电时保持亮屏”开关：host 侧轮询 BatteryService，接入电源时覆盖屏幕熄屏时间，拔电、关闭或卸载时恢复。
- DSH Desktop `0.2.2-rc.5` 实测：设备面板打开、HDC 截图预览、附件写入 Composer 均通过。

### 离线优先

- 将 devecocli 契约升级到 `1.3.12`；文档资产改用 common + knowledgebase 布局，文档更新为 13,836 篇。
- 新增 `@dsh-harmony/harmony-docs`：离线 `docs.zip`、FTS5 `index.zip`、官方 `SKILL.md`、模板和 `arkts-check.cjs`。
- `harmony_docs_search` 优先使用离线 FTS5；新增 `harmony_docs_read`、`harmony_docs_catalog`，不再依赖本机 devecocli 读取文档。
- 新增 `scripts/sync-deveco-assets.mjs`：从本地 `@deveco/deveco-cli-common` 同步资产，生成 SHA-256 manifest，支持 `--check` / `--write`。

### 直接工具链

- HDC 改为设备、截图、UI layout/click/text、hilog 的首选路径；新增 `hdcProbe` 和 `not-installed/no-device/unauthorized/ready` 状态。
- 新增 HDC 安装指引和 `dsh-harmony config set hdc/studio/sdk/devecocli`。
- 新增 `harmony_config` 工具，可查看或设置本地 HDC/Studio/SDK/devecocli 路径。
- `harmony_build` 优先直接调用 DevEco Studio/CLT 的 hvigor + ohpm；`harmony_run` 常规路径使用 hvigor + HDC install/start。
- `harmony_check_arkts` 优先直接调用内置 `arkts-check.cjs`。
- devecocli 保留为可选后端，主要用于 auth、signature、emulator、apply/hotreload。

### 验证

- 隔离工程 `DshHarmonySmoke` 已通过直接 ArkTS 检查和直接 hvigor build。
- 新建模板工程已通过直接 hvigor build 和 CodeLinter smoke。
- 真机 HDC 设备列表、截图、UI layout 和 hilog 通过。
- DSH Desktop 已重启并重新启用插件；插件详情显示组件“运行中”，右侧设备面板正常打开。
- 测试扩展到 113 个；Vitest 改为顺序执行，避免进程树/HDC 测试并行争用。

## 0.1.0 (2026-11-30)

### 核心

- 新增 `@dsh-harmony/core`：`devecocli` 定位/执行、HarmonyOS 工程识别、设备列表、截图、文档、ArkTS 检查、UI 操作和错误映射。
- HDC 自动发现支持：
  - `HDC_PATH`；
  - PATH；
  - DevEco Studio SDK；
  - `~/Library/OpenHarmony/Sdk/<版本>/toolchains/hdc`；
  - `~/Library/Huawei/Sdk/<版本>/toolchains/hdc`。
- 设备列表将 `kind=device` 映射为 `Connected`，保留 `deviceType`。
- `devecocli` 不可用时，设备列表和截图可回退 HDC。
- 命令执行改为独立进程组回收；超时/取消会结束整组进程，并在宽限期后主动结束调用，避免孙进程持有管道导致挂起。
- 截图路径统一收口到 `$DSH_HOME/plugin-data/dsh-harmony/screenshots/`，新增 `resolveScreenshotOutput` 路径校验。

### CLI

- 新增 `dsh-harmony` 命令：`doctor`、`project`、`device`、`build`、`run`、`log`、`docs`、`check arkts`、`ui`。
- 支持 `--json` 输出，便于自动化和 DSH 工具调用。

### DSH 插件

- 注册 12 个 `harmony_*` 工具。
- 注册 `harmony-device`、`harmony-arkts` Skill。
- 新增 `/harmony/device/list`、`/capture`、`/image` host 路由。
- 新增 Composer 上方“HarmonyOS 设备”条：设备选择、刷新、截图预览、附加到对话。
- 修复 `cannot get property "skills" without inject`：`inject` 同时包含 `tools` 和 `skills`。
- 工具默认使用 DSH 会话 `cwd`，不再回退到宿主进程目录。
- `harmony_screenshot` 的 `output` 限制在 DSH 截图目录内；图片路由使用 realpath 并拒绝符号链接。

### 文档与验证

- 真机 `nova 14` 验收：设备发现、截图、HDC 回退、UI layout、点击、日志通过。
- 隔离工程 `DshHarmonySmoke`：工程识别、`check arkts`、`build` 通过。
- 真机 `run --skip-build` 因未配置签名被拒绝，错误正确透传。
- 新增 quickstart、架构、开发、测试、发布、真机验收和路线图文档。
- 测试扩展到 28 个，新增进程组超时/取消、SIGTERM 忽略后的强杀、截图路径边界、路由符号链接和会话 `cwd` 用例。

## 后续计划

- `verify_ui` 多模态验证（`ui-verification-mcp`）。
- DFX AppFreeze/CppCrash/JSCrash 分析。
- 设计稿转 ArkTS。
- 截图历史、设备设置页。
- 真机 install/run 与签名流程。
