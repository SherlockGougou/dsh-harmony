# devecocli 与 dsh-harmony 能力/落盘对照清单

- 核对日期：2026-11-30
- 上游：`devecocli 1.3.12`；本文以 Homebrew 入口 `/opt/homebrew/bin/devecocli` 为例
- 插件：workspace `0.1.0`；DSH `0.2.2-rc.5`
- 稳定契约：`contracts/harmony-capabilities.yaml`
- 资产版本：`packages/harmony-docs/deveco/1.3.12`
- 离线文档：13,836 篇、22,801 个 segment、6 个 catalog
- 插件对外：29 个 DSH 工具、2 个 Skill、6 个设备 HTTP 路由和 1 个设备面板

结论：`dsh-harmony` 不是 devecocli 的全量代理，而是“本地 HDC、hvigor/ohpm、离线文档
优先，devecocli 可选兜底”的能力层。当前已覆盖工程创建、构建/运行、设备与应用生命周期、
UI 定位和手势、日志、文档、代码检查和受限签名；`verify`、`design2arkts`、`testing`、
LSP 和上游插件管理仍未接入。

本清单依据 devecocli 帮助、源码、manifest、契约和实际路径生成。登录、签名生成、模拟器启动、
真机安装/运行、`verify`、`testing` 等外部依赖能力未执行端到端验收。

## 状态定义

| 状态 | 含义 |
|---|---|
| 子集 | 有 DSH 工具或 CLI 入口，但只覆盖上游部分子命令或参数 |
| 仅静态资产 | 只保存了文档、Skill、模板或脚本，没有对应运行时命令 |
| 未接入 | 没有 DSH 工具、CLI 子命令或 HTTP 路由 |
| 插件扩展 | devecocli 没有一一对应的插件自有能力 |

## 顶层能力对照

| devecocli 命令族 | 上游主要能力 | 插件状态 | 插件入口与实现 | 主要缺口 |
|---|---|---|---|---|
| `build` | 构建、`clean`、product/module/target、build mode、signing config、debug line | 子集 | `harmony_build`、`dsh-harmony build`；`packages/core/src/hvigor.ts`、`deveco-cli.ts` | signing config 会主动回退 devecocli；debug line 已支持直接 hvigor |
| `run` | 构建安装启动、ability、uninstall、skip build、quickfix、hot reload、debug line | 子集 | `harmony_run`、`dsh-harmony run`；`packages/core/src/run.ts`、`deveco-cli.ts` | apply/hot reload/hot-reload-apply/debug-line 已透传 devecocli；直接 run 不支持这些协议 |
| `update` | 自更新 devecocli | 未接入 | 无 | 不在插件职责内，但设置页也没有版本操作入口 |
| `device` | list/view、应用、文件、剪贴板、屏幕、字体、深浅色、定位、弱网、媒体、亮灭屏、解锁、时间、sqlite3 | 子集 | `harmony_device_list/info`、`harmony_app_*`；`packages/core/src/hdc.ts`、`device-control.ts` | 已实现详情、应用列表/信息/启动/停止/安装/卸载/缓存/数据；文件、剪贴板、字体、定位、弱网、媒体等未接入 |
| `emulator` | 镜像、许可、实例生命周期、折叠、电量、位置、传感器、运动场景 | 子集 | `harmony_emulator`；`packages/core/src/deveco-cli.ts` | 只封装 list/start/stop；镜像、许可、传感器等未暴露 |
| `auth` | 登录、登出、状态、团队 | 子集 | `harmony_auth_status`、`dsh-harmony auth status` | 只读状态；登录保留人工 devecocli 流程 |
| `skills` | 查询、安装、删除 Skill、选择 Agent/项目 | 子集 | 注册自有 `harmony-device`、`harmony-arkts`；`packages/dsh-plugin/src/index.ts` | 无 Skill 市场管理；资产包中的官方 `SKILL.md` 未注册 |
| `plugin` | 白名单 Agent 插件安装、更新、卸载 | 未接入 | 无 | 插件自身由 DSH 安装，不提供上游 plugin manager |
| `log` | HiLog、崩溃、本地栈分析、JSON/report、实时跟随 | 子集 | `harmony_log`；`packages/core/src/hdc.ts`、`deveco-cli.ts` | 无 `--stack`、`--path`、`--format`、`--follow`；HDC 崩溃路径会忽略部分过滤参数 |
| `create` | 新建 HarmonyOS 应用工程、API/设备类型/bundle 配置 | 已实现 | `harmony_create`、`dsh-harmony create`；`packages/core/src/create.ts` | 基于内置模板；缺失的基础图标会生成透明占位 PNG |
| `init` | 安装内置 Skill、配置 deveco-mcp/HomeGraph MCP | 未接入 | 无 | 插件使用自己的 Skill 注册和 DSH 配置机制 |
| `serve` | stdio MCP、ArkTS/Clangd LSP | 未接入 | 无 | 路线图中的独立 `harmony-mcp` 尚未实现 |
| `docs` | search/read/catalog/update | 子集 | `harmony_docs_search/read/catalog`；`packages/core/src/docs.ts` | search/read/catalog 都有 devecocli fallback；无 docs update |
| `ui` | layout/find/wait/window/screenshot/screenrecord/点击/滑动/输入/滚动/缩放/按键 | 子集 | layout、find/wait、坐标/selector click/text、双击/长按/滑动/拖拽/惯性/方向滑动/按键；`packages/core/src/hdc.ts`、`ui-actions.ts`、`ui-selector.ts` | 缺 window、screenrecord、cleartext、精确滚动/缩放/旋转；长按时长在直接 HDC 路径使用系统默认 |
| `check` | compat、lint、arkts | 子集 | `harmony_check_arkts/lint/compat`；`packages/core/src/arkts.ts`、`quality.ts`、`deveco-cli.ts` | lint/compat 直接调用 Studio/CLT 组件，失败回退 devecocli |
| `signature` | 生成 p12/csr/cer/p7b 并写项目签名配置 | 子集 | `harmony_signature_generate`、`dsh-harmony signature generate` | 通过 devecocli 生成；必须 `confirm=true`；登录仍需人工 |
| `design2arkts` / `d2a` | 设计输入、快照、页面导入、资源、评分、验证、HDS 迁移 | 未接入 | 无 | 路线图中的“设计稿转 ArkTS Skill”尚未实现 |
| `verify` | 自然语言 UI 验证、日志、截图、AppAnalyzer | 未接入 | 无 | 路线图中的 `verify_ui` 与多模态模型配置尚未实现；当前验证环境未启用 AppAnalyzer |
| `testing` | 透传 DevEco Testing CLI | 未接入 | 无 | 当前验证环境未安装 DevEco Testing，不能作为已验证能力 |

## devecocli 顶层命令索引

| 命令族 | 子命令或关键参数 |
|---|---|
| `build` | `build`、`build clean` |
| `run` | `--module`、`--device`、`--product`、`--build-mode`、`--ability`、`--uninstall`、`--skip-build`、`--apply`、`--hotreload`、`--hotreload-apply`、`--debug-line` |
| `device` | `list`、`view`、`app`、`file`、`clipboard`、`screen`、`font`、`viewmode`、`location`、`network-sim`、`playback`、`wake`、`sleep`、`status`、`unlock`、`open-control-center`、`open-notification-center`、`time`、`timezone`、`sqlite3` |
| `emulator` | `image`、`license`、`list`、`start`、`stop`、`create`、`delete`、`shake`、`power`、`rotate`、`volume`、`fold`、`battery`、`geolocation`、`scene`、`sensor` |
| `auth` | `login`、`logout`、`status`、`team list` |
| `skills` | `list`、`find`、`add`、`remove` |
| `plugin` | `list`、`install`、`update`、`uninstall` |
| `log` | HiLog、崩溃、本地栈分析、`--format`、`--follow` |
| `create` | `--project-path`、`--app-name`、`--bundle-name`、`--api-level`、`--device-types` |
| `init` | Skill 安装、MCP 配置、`--with-homegraph` |
| `serve` | `mcp`、`lsp --arkts`、`lsp --cpp` |
| `docs` | `search`、`read`、`catalog`、`update` |
| `ui` | `layout`、`find`、`wait`、`window`、`screenshot`、`screenrecord`、`click`、`doubleclick`、`longclick`、`swipe`、`fling`、`drag`、`dircfling`、`text`、`cleartext`、`scrolltostart`、`scrolltoend`、`scrollsearch`、`pinch`、`press_key`、`rotate` |
| `check` | `compat`、`lint`、`arkts` |
| `signature` | `generate` |
| `design2arkts` / `d2a` | `workflow`、`resolve`、`export`、`inspect`、`preview`、`register`、`registry`、`import`、`doctor`、`configure`、`skills`、`mcp`、`run`、`recognize`、`score`、`resources`、`verify`、`report`、`scoring-workflow`、`arkui2hds`、`react-to-arkui`、`solution-design` |
| `verify` | 主验证、`init`、`log`、`screenshot`、`appanalyzer` |
| `testing` | 参数整体透传 DevEco Testing CLI |
| `update` | 更新 devecocli |

## 已实现的 DSH 工具与落盘

DSH 当前注册 29 个 `harmony_*` 工具。除特别说明外，工具默认工程目录取当前会话
`cwd`，不取 DSH 宿主进程目录。

| DSH 工具 | 底层链路 | 主要源码 | 写入或落盘 |
|---|---|---|---|
| `harmony_doctor` | Node、Studio/CLT、HDC、文档、配置、工程检查；devecocli 仅探测 | `packages/dsh-plugin/src/index.ts`、`packages/core/src/deveco-cli.ts` | 文档状态检查可能首次解压 `search.db` |
| `harmony_project` | JSON5 解析工程配置 | `packages/core/src/project.ts` | 只读 |
| `harmony_create` | 复制内置模板并写入 bundleName、名称、设备类型和 SDK | `packages/core/src/create.ts` | 新工程目录；缺失的基础图标写透明 PNG |
| `harmony_config` | 读取或写入 HDC/Studio/SDK/devecocli 路径 | `packages/core/src/config.ts` | `config.json`，原子替换并设为 `0600` |
| `harmony_auth_status` | devecocli `auth status` | `packages/core/src/deveco-cli.ts` | 只读 |
| `harmony_signature_generate` | devecocli `signature generate`，必须确认 | `packages/core/src/deveco-cli.ts` | `~/.ohos/config/`，并写项目 `build-profile.json5` |
| `harmony_build` | hvigor + ohpm，失败回退 devecocli | `packages/core/src/hvigor.ts`、`deveco-cli.ts` | 工程内 `.hvigor/`、`oh_modules/`、模块 `build/` |
| `harmony_run` | hvigor 构建，HDC 安装和启动；apply/hot reload 依赖 devecocli | `packages/core/src/run.ts`、`deveco-cli.ts` | 读取模块构建产物并安装到设备，不另建插件产物目录 |
| `harmony_device_list` | HDC 优先，异常时回退 devecocli | `packages/core/src/device.ts`、`hdc.ts` | 只读 |
| `harmony_device_info` | HDC `param get` | `packages/core/src/device-control.ts` | 只读 |
| `harmony_emulator` | devecocli emulator list/start/stop | `packages/core/src/deveco-cli.ts` | 无插件落盘；实例由 DevEco Emulator 管理 |
| `harmony_app_list` | HDC `bm dump -a -l` | `packages/core/src/device-control.ts` | 只读 |
| `harmony_app_info` | HDC `bm dump -n` | `packages/core/src/device-control.ts` | 只读 |
| `harmony_app_control` | HDC `aa`/`bm`，破坏性操作必须 confirm | `packages/core/src/device-control.ts` | 安装包临时推送到 `/data/local/tmp/`，完成后清理 |
| `harmony_screenshot` | HDC 截图优先，失败回退 devecocli | `packages/core/src/device.ts`、`hdc.ts`、`screenshot.ts` | 仅允许写入插件截图目录 |
| `harmony_log` | HDC HiLog/faultlog，失败回退 devecocli | `packages/core/src/hdc.ts`、`deveco-cli.ts` | 只读 |
| `harmony_docs_search` | 离线 FTS5，失败回退 devecocli | `packages/core/src/docs.ts`、`deveco-cli.ts` | 首次使用解压 `search.db` 到缓存 |
| `harmony_docs_read` | 离线 `docs.zip`，失败回退 devecocli | `packages/core/src/docs.ts`、`packages/cli/src/index.ts` | 只读 |
| `harmony_docs_catalog` | 离线 manifest，失败回退 devecocli | `packages/core/src/docs.ts`、`deveco-cli.ts` | 只读 |
| `harmony_check_arkts` | 内置 `arkts-check.cjs`，失败回退 devecocli | `packages/core/src/arkts.ts`、`deveco-cli.ts` | 默认只检查；`fix` 可能修改工程 `.ets` 文件 |
| `harmony_check_lint` | Studio/CLT CodeLinter，失败回退 devecocli | `packages/core/src/quality.ts`、`deveco-cli.ts` | 报告由调用方指定 |
| `harmony_check_compat` | Studio/CLT apiscan，失败回退 devecocli | `packages/core/src/quality.ts`、`deveco-cli.ts` | CSV 报告由调用方指定 |
| `harmony_ui_layout` | HDC `uitest dumpLayout`，失败回退 devecocli | `packages/core/src/hdc.ts`、`deveco-cli.ts` | 临时目录和设备 `/data/local/tmp/` 文件，完成后清理 |
| `harmony_ui_find` | HDC 布局 + selector，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`ui-selector.ts` | 只读 |
| `harmony_ui_wait` | HDC 布局轮询，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`ui-selector.ts` | 只读 |
| `harmony_ui_gesture` | HDC doubleClick/longClick/swipe/drag/fling/dircFling，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`hdc.ts` | 无稳定落盘 |
| `harmony_ui_key` | HDC keyEvent，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`hdc.ts` | 无稳定落盘 |
| `harmony_ui_click` | HDC 坐标、id 或 selector 点击，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`hdc.ts` | 无稳定落盘 |
| `harmony_ui_text` | HDC 焦点、坐标、id 或 selector 输入，失败回退 devecocli | `packages/core/src/ui-actions.ts`、`hdc.ts` | 无稳定落盘 |

## HTTP 路由与设备面板

| 路由 | 能力 | 数据位置 |
|---|---|---|
| `POST /harmony/device/list` | 设备列表 | 无落盘 |
| `POST /harmony/device/capture` | 抓取完整截图 | `screenshots/device-<timestamp>.png` 或 `.jpeg` |
| `POST /harmony/device/preview` | 抓取单帧预览并直接返回 base64 | `screenshots/previews/<device-key>.latest.png` 或 `.jpeg` |
| `GET /harmony/device/awake` | 查询充电保持亮屏状态 | 无落盘 |
| `POST /harmony/device/awake` | 开关充电保持亮屏 | 无落盘；修改设备屏幕超时，卸载时恢复 |
| `GET /harmony/device/image` | 读取截图目录内图片 | 仅读取截图目录，realpath 校验并拒绝符号链接 |

设备面板支持设备选择、刷新取帧、保存、复制、附加到 Composer 和充电保持亮屏。
预览目录按设备只保留最新一帧，整个目录最多 8 帧；临时文件和备份文件会清理。
“保存”进入浏览器/系统保存流程，默认下载位置不是插件固定路径。

## 插件自有能力

| 能力 | 插件入口 | 实现 | 与 devecocli 的关系 |
|---|---|---|---|
| 工具链诊断 | `harmony_doctor`、`dsh-harmony doctor` | `packages/core/src/deveco-cli.ts` | 统一检查本地工具链，devecocli 仅作为可选后端探测 |
| 工程识别 | `harmony_project`、`dsh-harmony project` | `packages/core/src/project.ts` | devecocli 构建时自行发现工程，插件提供稳定的只读结果 |
| 路径配置 | `harmony_config`、`config path/get/set/unset` | `packages/core/src/config.ts` | devecocli 使用环境变量和自身配置；插件维护独立配置 |
| 截图路径约束 | `harmony_screenshot` | `packages/core/src/screenshot.ts` | devecocli 允许调用方任意路径，插件强制限制在 DSH 截图目录 |
| 单帧预览缓存 | `/harmony/device/preview` | `packages/dsh-plugin/src/routes.ts` | devecocli 没有等价设备面板缓存 |
| 保存、复制、附加 | 右侧设备面板 | `packages/dsh-plugin/src/client/` | 使用 DSH conversation draft 和 Composer 附件 API |
| 充电保持亮屏 | `/harmony/device/awake` | `packages/dsh-plugin/src/charging-awake.ts` | 直接管理 HDC 屏幕超时，不是 devecocli 命令封装 |
| 离线文档 | `harmony_docs_*` | `packages/core/src/docs.ts` | 直接读取 FTS5 和 ZIP；缺失时回退 devecocli |
| 自有 Skill | `harmony-device`、`harmony-arkts` | `packages/dsh-plugin/skills/` | 面向插件工具，不依赖 devecocli Skill 管理 |

## 插件保存路径

`DSH_HOME` 未设置时，根目录为 `$HOME/.dsh`。

| 类别 | 默认路径 | 覆盖与行为 |
|---|---|---|
| 插件运行根 | `$DSH_HOME/plugin-data/dsh-harmony/` | `DSH_HOME` 覆盖；默认 `$HOME/.dsh/plugin-data/dsh-harmony/` |
| 配置 | `$DSH_HOME/plugin-data/dsh-harmony/config.json` | 字段：`hdcPath`、`devecoHome`、`sdkPath`、`devecoCliPath`；文件权限 `0600` |
| 截图 | `$DSH_HOME/plugin-data/dsh-harmony/screenshots/` | `harmony_screenshot` 相对路径相对于此目录，绝对路径必须位于此目录内 |
| 预览 | `$DSH_HOME/plugin-data/dsh-harmony/screenshots/previews/` | 每设备一个 `*.latest.png` 或 `.jpeg`；整个目录最多 8 帧 |
| 文档缓存 | `$DSH_HOME/plugin-data/dsh-harmony/docs/<version>/search.db` | 首次搜索或 doctor 文档检查时从 `index.zip` 解压 |
| 文档资产包 | 仓库 `packages/harmony-docs/deveco/1.3.12/`；安装后为 `@dsh-harmony/harmony-docs/deveco/1.3.12/` | 含约 52 MB `docs.zip`、约 11.3 MB `index.zip`、`SKILL.md`、模板、`arkts-check.cjs`、manifest |
| 文档资产缓存候选 | `$DSH_HOME/plugin-data/dsh-harmony/docs/current/`、`$DSH_HOME/plugin-data/dsh-harmony/deveco/<version>/` | `DSH_HARMONY_DOCS_ROOT` 优先于包资产和缓存 |
| 构建产物 | `<project>/.hvigor/`、`<project>/oh_modules/`、模块 `build/<product>/outputs/` | 由 hvigor/ohpm 生成，不属于插件私有缓存 |
| HDC 远端临时文件 | `/data/local/tmp/dsh-harmony-<stamp>.jpeg`、`/data/local/tmp/dsh-harmony-layout-<stamp>.json` | 命令完成后清理；进程被强杀时可能残留 |
| 主机临时文件 | `os.tmpdir()` 下的 layout 临时目录 | `finally` 清理 |
| DSH 宿主操作记录 | `~/Library/Application Support/@deepseek-ai/dsh-desktop/plugin-operations/operations.jsonl` | DSH 宿主管理，不是插件自建日志 |

环境变量与查找顺序：

- `DSH_HOME`：插件配置、截图、预览和文档缓存根目录。
- HDC：`HDC_PATH` > 配置 `hdcPath` > `PATH` > `DEVECO_SDK_HOME`/`OHOS_SDK_HOME`/`HOS_SDK_HOME` > SDK 默认目录 > Studio > CLT。
- 文档：显式 `assetsRoot` > `DSH_HARMONY_DOCS_ROOT` > `@dsh-harmony/harmony-docs` 包 > 本地缓存。
- devecocli：`DEVECO_CLI_PATH` > 配置 `devecoCliPath` > `PATH` > DevEco Code 包 > Offline 资源目录。

插件不会读取或写入 devecocli 的账号凭据；`devecoCliPath` 和文档缓存只保存在
`$DSH_HOME/plugin-data/dsh-harmony/`。

## devecocli 保存路径

devecocli 的路径比插件分散，且部分位于用户目录、项目目录或调用方指定位置。

| 类别 | 默认路径或规则 | 说明 |
|---|---|---|
| CLI 入口 | `/opt/homebrew/bin/devecocli` | Homebrew 安装示例；实际位置由 `DEVECO_CLI_PATH` 或配置决定 |
| npm 包 | `/opt/homebrew/lib/node_modules/@deveco/deveco-cli/` | 全局 npm 安装示例；实现位于嵌套 `@deveco/deveco-cli-common` |
| 默认数据根 | `~/.local/share/deveco-cli/` | `DEVECO_CLI_DATA_DIR` 可覆盖 |
| 配置与凭据 | `~/.config/deveco-cli/` | 区域配置、加密账号凭据、UI Verify 配置等；不展开凭据内容 |
| 账号密钥 | `~/.local/share/deveco-cli/keys/` | standalone 加密密钥材料 |
| 文档索引 | `~/.local/share/deveco-cli/docs/.index/search.db` | 实测约 39.8 MB |
| 下载文档 | `<dataDir>/doc-data/<version>/`、`<dataDir>/doc-data/current.json` | `docs update` 使用 |
| 随包文档 | `@deveco/deveco-cli-knowledgebase/docs.zip`、`index.zip` | 安装包自带 |
| 更新缓存 | `<dataDir>/update/cache.json` | 版本检查 |
| 遥测 | `<dataDir>/TraceLogData/<region>/` | install id、trace secret、telemetry 和 upload state；属敏感运行数据 |
| Skill 存储 | `<dataDir>/skills/`；项目/Agent 目录另建链接 | `skills add/remove` 使用 |
| 插件缓存 | `<dataDir>/plugins/store/`、`plugins/data/` | 卸载不清理这两处缓存 |
| UI 截图 | `ui screenshot --path <目录或 PNG 文件>` | 没有默认目录；目标 PNG 不能已存在 |
| 录屏 | `ui screenrecord --path <目录或 MP4 文件>` | 只支持真机 |
| UI Verify 配置 | `~/.config/deveco-cli/ui_verification_config.json` | 未设置 `DEVECO_CLI_DATA_DIR` 时；设置后移到 `<dataDir>/ui_verification_config.json` |
| UI Verify 运行产物 | `os.tmpdir()/ui-verification/cache/<id>/` | 含 `verify.log` 和截图；默认缓存 15 个任务 |
| Verify 导出 | `verify screenshot --save-path <dir>` | 目录不存在时自动创建 |
| 签名材料 | `~/.ohos/config/` | `.p12/.csr/.cer/.p7b`；同时改写项目 `build-profile.json5` |
| 新建工程 | `create --project-path <path>` | 缺省 `./<app-name>` |
| Design2ArkTS | `<project>/.deveco/design2arkts/`、`.deveco/d2a/` 或旧版 `.deveco/design2arkui/` | 运行目录 `runs/<UUID>/`，导出在 `exports/<PageName>/` |
| Testing 日志 | `<dataDir>/logs/testing-*.log`、`testing-latest.log` | Testing 客户端能力；当前验证环境未安装 |

## 共享目录与冲突边界

- 插件运行状态集中在 `$DSH_HOME/plugin-data/dsh-harmony/`，不写 devecocli 的
  `~/.config/deveco-cli`、`~/.local/share/deveco-cli` 或 `~/.ohos/config`。
- 双方共享工程侧的 `.hvigor/`、`oh_modules/`、模块 `build/` 和根目录
  `build-profile.json5`。不应并行执行两边的 clean/build；未来若插件增加签名能力，
  必须避免与 devecocli 同时改写 `build-profile.json5`。
- 插件截图被限制在 DSH 截图目录；devecocli 截图和录屏使用调用方指定的任意可写路径，
  两者不能假设相同的目录边界。
- 插件离线文档是独立的包资产与缓存；devecocli 文档索引在用户数据目录，双方不会互相覆盖。
- HDC 远端临时文件使用不同前缀，但都位于设备 `/data/local/tmp/`；异常终止时都可能残留。
- 插件当前不读取、复制或修改 devecocli 账号凭据、UI Verify API key 或签名材料。

## 对照发现的偏差

- `harmony_ui_gesture` 的 `longclick` 直接 HDC 路径使用系统默认长按时长；需要精确时长时应使用
  devecocli 回退。
- HDC layout 仍直接返回 JSON，`format` 只影响 devecocli 回退；HDC crash 日志会忽略部分
  `level/bundleName/keyword/tail/from/to` 过滤。
- 直接 ArkTS 检查的工具链解析不读取插件 `config.json` 的 `devecoHome`/`sdkPath`，
  只配置这两个字段时仍可能回退 devecocli。
- `check compat` 的直接路径需要调用方显式提供 start/end 版本和可用模块；否则回退
  devecocli。
- `create` 会为缺失的基础图标写入透明占位 PNG；后续可改为同步完整模板图片资源。
- `harmony_signature_generate` 只负责调用 devecocli；登录仍必须人工完成。
- `verify_ui`、`design2arkts`、Testing、LSP 和上游 plugin manager 仍未接入。
- `manifest.json` 的 `toolHelp` 只有 18 个键，覆盖根帮助和 7 个核心命令族；
  不包含 emulator、auth、skills、plugin、create、init、serve、signature、
  design2arkts、verify、testing，不能当作完整上游能力清单。

## verify_ui 与 MCP 评估

- `verify_ui` 不建议现阶段自研多模态验证引擎。可行方案是薄封装
  `devecocli verify`，沿用其模型配置、任务 ID、日志和截图导出；必须要求显式确认、
  设置超时和成本边界，并继续保持登录/模型 API key 不进入插件配置。
- 独立 MCP 有价值，但应拆成单独的 `@dsh-harmony/mcp` 包，复用
  `@dsh-harmony/core` 的工具/invoke 层；不要放进 `dsh-plugin`，否则会混淆 DSH host
  扩展和通用 MCP server 的生命周期。
- 当前更值得继续做的是 `ui scroll/search`、`window`、`screenrecord`、`check compat`
  的版本选择体验，以及真机安装/签名验收，而不是先复制 Design2ArkTS 或 LSP。

## 主要依据

- `contracts/harmony-capabilities.yaml`
- `upstream/manifest.json`
- `packages/harmony-docs/deveco/1.3.12/manifest.json`
- `packages/dsh-plugin/src/index.ts`
- `packages/dsh-plugin/src/routes.ts`
- `packages/cli/src/index.ts`
- `packages/core/src/`
- 验证环境中的 `devecocli 1.3.12` 顶层及子命令 `--help`
- 验证环境中的配置、截图、文档缓存和 devecocli 数据目录存在性检查
