# DSH Harmony

面向 HarmonyOS 开发的 Agent 能力层，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件体系落地。

这个项目不是 DevEco Code 的复刻，也不重新实现 Agent 内核。它把鸿蒙相关能力收敛到独立的 `harmony-core`：文档、HDC、hvigor/ohpm 和 ArkTS 检查优先使用本地 DevEco 工具链与插件内置资产，`devecocli` 只作为可选后端。

## 分层

```text
DSH Desktop / Web
        ↓
@dsh-harmony/dsh-plugin      DSH 工具、Skill、Agent 接入
        ↓
@dsh-harmony/core            工程、HDC 探针、hvigor/ohpm、截图、文档
        ↓
@dsh-harmony/harmony-docs    离线文档、索引、官方 SKILL、模板、arkts-check
        ↓
DevEco Studio / CLT / HDC    本地工具链；devecocli 可选
```

## 快速开始

要求 Node.js >= 24.22.3、pnpm >= 11。

最短使用路径见 [docs/quickstart.md](docs/quickstart.md)。

```bash
pnpm install
pnpm build
pnpm test
```

先验证本机鸿蒙工具链：

```bash
node packages/cli/dist/index.js doctor
node packages/cli/dist/index.js project
node packages/cli/dist/index.js device list
```

当前已验证：

- `pnpm build`、`pnpm test` 通过（113 个测试）；
- DSH `0.2.2-rc.5` 能把本插件作为本地 Bundle 安装，并在 `--dump-config` 中显示 `dsh-harmony` 行；
- DSH Web profile 能启动，插件模块正常加载；
- 离线文档包包含 13,836 篇文档和 FTS5 索引，`docs search/read/catalog` 不启动 devecocli 也能工作；
- 真机 `nova 14`：HDC 设备发现、截图、UI layout、hilog 读取和 DSH 插件工具执行均通过；
- `doctor` 能从 `~/Library/OpenHarmony/Sdk/23/toolchains/hdc` 自动发现 HDC `3.2.0f`，无需设置 `HDC_PATH`。
- 隔离工程 `DshHarmonySmoke`：工程识别、直接 `arkts-check.cjs` 检查、直接 `hvigor` 构建均通过；真机 `run --skip-build` 因未配置签名被拒绝，错误已正确透传。

`devecocli` 现在是可选能力，用于 `auth`、`signature`、`emulator`、`apply/hotreload` 等命令。需要时可显式指定：

```bash
export DEVECO_CLI_PATH=/opt/homebrew/lib/node_modules/@deveco/deveco-code/node_modules/@deveco/deveco-cli/cli.js
```

也支持 `devecocli` 在 PATH、DevEco Code npm 包内置位置以及 Offline 版资源目录中自动查找。

## CLI 命令

```text
dsh-harmony doctor
dsh-harmony project [path]
dsh-harmony create [path] [--app-name MyApp] [--bundle-name com.example.myapp]
dsh-harmony device list [--json]
dsh-harmony device info [--json]
dsh-harmony device app list [--filter text]
dsh-harmony device app foreground
dsh-harmony emulator list
dsh-harmony device screenshot <out> [--device <serial>]
dsh-harmony build [path] [--product default] [--module entry] [--mode debug] [--debug-line]
dsh-harmony run [path] [--module entry] [--device <serial>] [--hotreload|--hotreload-apply file] [--debug-line]
dsh-harmony log [--device <serial>] [--crash] [--level E] [--tail 200]
dsh-harmony docs search <keywords...>
dsh-harmony docs read <documentId>
dsh-harmony docs catalog
dsh-harmony check arkts [files...]
dsh-harmony check lint [paths...] [--format json]
dsh-harmony check compat [files...] --start-version <version> --end-version <version>
dsh-harmony ui layout [--device <serial>]
dsh-harmony ui find 'text=设置' [--all] [--timeout 3000]
dsh-harmony ui wait 'text=设置' [--timeout 3000] [--disappear]
dsh-harmony ui click [x y | --selector 'text=设置' | --id node-id]
dsh-harmony ui text "hello" [x y | --selector 'id=name_input' | --id node-id]
dsh-harmony ui swipe --start 'id=list' --end 'id=bottom'
dsh-harmony ui press-key back
dsh-harmony config path
dsh-harmony config set hdc /path/to/hdc
dsh-harmony config set studio /path/to/DevEco-Studio.app
```

构建优先直接调用 DevEco Studio/CLT 的 `hvigor + ohpm`；设备、截图、UI 和日志优先直接走 HDC；`run` 常规路径使用 hvigor 构建后由 HDC 安装/启动。`devecocli` 只在直接工具链不可用或使用 `apply/hotreload` 时回退。

## 在 DSH 中使用

构建后，插件包位于 `packages/dsh-plugin`。可以直接安装本地包：

```bash
dsh plugin --profile desktop add ./packages/dsh-plugin
```

从 GitHub Release 安装预构建包（不要求 npm 发布）：

```bash
dsh plugin --profile desktop add \
  https://github.com/SherlockGougou/dsh-harmony/releases/latest/download/dsh-harmony.tgz
```

Release 包含插件代码、离线文档、索引、SKILL、模板和 ArkTS 检查脚本。文档工具优先
读取随包资产；资产缺失或损坏时回退 devecocli，也可以设置 `DSH_HARMONY_DOCS_ROOT`
指向自定义文档目录。

本地开发时可以直接链接源码：

```bash
dsh plugin --profile web add ./packages/dsh-plugin
dsh --profile web --dump-config | rg dsh-harmony
```

本地链接会提示 peerDependencies 未从链接目标解析；这是 pnpm link 的已知行为，DSH 运行时会提供这些 peer。发布 npm 包后不会出现这个问题。

插件自带 `cordis.patch.yml`，安装并启用后会注册 29 个 `harmony_*` 工具和两个 Skill：

- `harmony-device`：设备发现、应用生命周期、selector UI 操作、截图和 HDC 使用边界；
- `harmony-arkts`：ArkTS/ArkUI 代码生成的基本约束。

当前阶段优先使用 DSH 官方 Desktop/Web。插件在会话头部提供“设备”入口，点击后在 DSH 右侧栏打开“HarmonyOS 设备”面板：选择设备、右上角刷新并获取一帧最新画面、保存/复制/附加当前画面，以及“充电时保持亮屏”；同时保留 `harmony_device_list`、`harmony_screenshot` 等 Agent 工具。

Agent 工具的默认项目目录取当前 DSH 会话的 `cwd`，不再使用宿主进程目录。`harmony_screenshot` 的
`output` 默认且只能位于 `$DSH_HOME/plugin-data/dsh-harmony/screenshots/`；相对路径相对该目录解析。

## 当前限制

- `run --apply` / `--hotreload` / `--hotreload-apply` 仍需要 devecocli：它们依赖 quickfix/hot-reload 协议，后续再迁移。
- `auth login`、`signature generate`、`emulator` 和 `verify` 仍由 devecocli/DevEco 提供；插件只提供受限封装或人工流程。
- 直接 `run` 的安装/启动路径已由 fake HDC 测试覆盖；真机签名安装尚未重新验收。
- 还没有 `verify_ui` 多模态验证工具；UI 已支持 selector find/wait、点击/输入、双击/长按/滑动/拖拽/方向滑动和按键。
- 右侧设备面板已支持单帧刷新、保存、复制、附加到 Composer 和充电时保持亮屏；预览缓存对每台设备只保留一帧，整个目录最多 8 帧，刷新会覆盖旧帧。截图历史、更多设备设置仍在后续阶段。
- “充电时保持亮屏”依赖 HDC 和 DSH host 进程，通过覆盖系统熄屏时间实现；HarmonyOS 7.0 没有可直接读写的系统级开关。
- 真机设备、截图、UI selector、日志和直接 build 已验证；应用安装/卸载、签名和模拟器仍需单独验收。

## 上游同步

离线文档、索引、官方 SKILL、模板和 `arkts-check.cjs` 来自
`@deveco/deveco-cli-common` / `@deveco/deveco-cli-knowledgebase`，打包为
`@dsh-harmony/harmony-docs`。上游 npm 包声明 MIT；本项目保留上游 LICENSE、
`THIRD-PARTY-LICENSES` 和来源版本。更新上游时重新同步并跑契约测试，不把
devecocli runtime 复制进插件。

工具契约见 [`contracts/harmony-capabilities.yaml`](contracts/harmony-capabilities.yaml)。

真机验收记录见 [`docs/real-device-test.md`](docs/real-device-test.md)。

```bash
pnpm sync:deveco
pnpm sync:deveco-assets --check
```

`sync:deveco` 只读取公开 npm 元数据并输出版本计划；`sync:deveco-assets` 从已安装的 devecocli 公共资产同步文档、索引、SKILL、模板和检查脚本，并写入哈希清单。具体策略见 [docs/sync.md](docs/sync.md)。

许可证边界见 [docs/licensing.md](docs/licensing.md)。

## 开发与贡献

- [AGENTS.md](AGENTS.md)：子项目规则
- [CONTRIBUTING.md](CONTRIBUTING.md)：环境、本地 DSH 安装、提交流程
- [docs/development.md](docs/development.md)：双端构建、路由、右侧设备面板
- [docs/testing.md](docs/testing.md)：测试分层、DSH/真机验收
- [docs/distribution.md](docs/distribution.md)：npm 发布与 profile 安装
- [docs/marketplace.md](docs/marketplace.md)：DSH 插件市场收录与 GitHub Release
- [docs/licensing.md](docs/licensing.md)：项目代码、上游资产与华为文档边界
- [CHANGELOG.md](CHANGELOG.md)：版本变更

## 许可证与商标

本项目使用 MIT。DSH 是 DeepSeek 的 MIT 开源项目，但 “DeepSeek Harness” 是 DeepSeek 的商标；本项目只以 “built on DSH / compatible with DSH” 描述关系，不使用官方品牌暗示背书。DevEco Studio、HDC 等华为工具由用户自行安装并遵守华为条款。
