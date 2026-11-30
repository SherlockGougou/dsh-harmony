# 快速使用

这个项目目前有两个使用入口：

1. **终端 CLI**：不启动 Agent，直接执行鸿蒙构建、设备、截图、日志、文档等命令。
2. **DSH 插件**：装进 DeepSeek Harness，让 Agent 自动调用 `harmony_*` 工具和 Skill。

它还不是一个独立安装的桌面应用；桌面 UI 目前使用 DSH 官方 Desktop/Web。

## 一次性初始化

```bash
git clone https://github.com/SherlockGougou/dsh-harmony.git
cd dsh-harmony
pnpm install
pnpm build
pnpm cli doctor
```

`doctor` 会显示 Node、DevEco 工具链、HDC、离线文档、配置文件和当前工程状态。版本号取决于本机安装；本项目当前内置文档版本为 `1.3.12`。

## 路径 A：终端直接用

```bash
# 设备
pnpm cli device list
pnpm cli device info
pnpm cli device app foreground
pnpm cli emulator list

# 截图，输出到 ./shots/，自动生成文件名
pnpm cli device screenshot ./shots

# UI 布局（JSON）
pnpm cli ui layout --json > layout.json

# 先查找元素，再点击/输入；避免猜坐标
pnpm cli ui find 'text=设置,type=Button' --json
pnpm cli ui wait 'text=设置' --timeout 3000
pnpm cli ui click --selector 'text=设置'
pnpm cli ui text 'hello' --selector 'id=name_input'
pnpm cli ui swipe --start 'id=list' --end 'id=bottom' --speed 1200

# 坐标点击和输入（多个设备时才需要 --device）
pnpm cli ui click 540 1500
pnpm cli ui text "hello"
pnpm cli ui press-key back

# 日志
pnpm cli log --level E --tail 50
pnpm cli log --crash --bundle com.example.app

# 工程识别、检查、构建
pnpm cli project /path/to/harmony-project
pnpm cli create ./MyApplication --app-name MyApplication --bundle-name com.example.myapplication
pnpm cli check arkts --project /path/to/harmony-project
pnpm cli check lint /path/to/harmony-project --format json
pnpm cli check compat /path/to/harmony-project --start-version 'HarmonyOS_6.1.0(23)_Release' --end-version 'HarmonyOS_26.0.0_Release'
pnpm cli build /path/to/harmony-project
pnpm cli run /path/to/harmony-project --skip-build

# 文档
pnpm cli docs search ArkTS Navigation
pnpm cli docs catalog
pnpm cli docs read "开发指南/..."

# HDC / Studio 配置
pnpm cli config path
pnpm cli config set hdc /path/to/hdc
pnpm cli config set studio /Applications/DevEco-Studio.app
```

`pnpm cli` 等价于：

```bash
node packages/cli/dist/index.js
```

如果你在别的目录执行，先用 `cd` 进入项目，或者使用绝对路径。

## 路径 B：装进 DSH，让 Agent 用

先安装 DSH（也可以继续用 `npx`）：

```bash
npm install -g @deepseek-ai/dsh@0.2.2-rc.5
```

构建并安装本插件到 DSH 的 `web` profile：

```bash
cd dsh-harmony
pnpm build
dsh plugin --profile web add ./packages/dsh-plugin
dsh --profile web --dump-config | rg dsh-harmony
```

启动 Web UI：

```bash
dsh --profile web --no-open
```

终端会打印带 token 的本地 URL，用浏览器打开后就可以对 Agent 说：

- “列出当前连接的鸿蒙设备，并截一张图”
- “读取当前页面的 UI 布局，找到设置入口并点击”
- “读取最近 50 行 E 级别日志”
- “构建 `/path/to/project`”
- “查一下 ArkTS 里 Navigation 的用法”

Agent 会自动使用 `harmony_device_list`、`harmony_screenshot`、`harmony_ui_layout`、`harmony_build`、`harmony_docs_search/read/catalog` 等工具，并加载 `harmony-device` / `harmony-arkts` Skill。

需要查看或设置 HDC/Studio/SDK/devecocli 路径时，可以让 Agent 调用 `harmony_config`；也可以直接使用 `pnpm cli config ...`。

在已打开的会话里，点击会话头部的“设备”按钮，右侧栏会打开“HarmonyOS 设备”面板：

- 选择设备；
- 右上角“刷新”重新扫描设备并抓取一帧最新画面；
- “保存”通过系统保存面板保存当前画面；
- “复制”把当前画面写入剪贴板；
- “附加”把当前画面加入当前消息附件；
- “充电时保持亮屏”接入电源时阻止自动熄屏，拔掉电源或关闭开关后恢复系统设置。

面板作为一个右侧栏 tab 与会话并存，不再占用 Composer 上方空间；重复点击“设备”会聚焦已打开的面板。
预览缓存按设备只保留一帧，整个预览目录最多保留 8 帧，刷新会覆盖旧帧；切换设备时客户端也会释放上一帧的 Blob 和 Object URL。
保存、复制、附加完成后会在面板底部显示自动消失的浮层提示，不挤占预览区高度。
“充电时保持亮屏”由插件通过 HDC 管理；退出 DSH、关闭开关或拔掉电源后会恢复设备原熄屏时间。

`harmony_screenshot` 的 `output` 默认且只能位于
`$DSH_HOME/plugin-data/dsh-harmony/screenshots/`；相对路径相对该目录解析。CLI 的
`device screenshot` 仍可显式指定任意输出目录。

如果用 DSH Desktop，把 profile 换成它的 desktop profile：

```bash
dsh plugin --profile desktop add ./packages/dsh-plugin
```

然后重启 DSH Desktop。也可以在 DSH 的 Plugins 页面安装发布后的 npm 包。

## 修改代码后

```bash
pnpm build
pnpm test
```

- CLI 改动：重新执行 `pnpm cli ...` 即可。
- DSH 插件改动：重新 `pnpm build`，然后重启 DSH（本地链接的插件不会自动替换已加载模块）。
- 上游版本变化：先跑 `pnpm sync:deveco` 查看计划，再按 `docs/sync.md` 做契约测试。

## 常见问题

### `devecocli` 找不到

`devecocli` 现在是可选后端，只有 `auth`、`signature`、`emulator`、`apply/hotreload` 等能力需要它。项目会依次查找 `DEVECO_CLI_PATH`、插件配置 `devecoCliPath`、PATH、DevEco Code npm 包内置位置和 Offline 资源目录。也可以显式指定：

```bash
export DEVECO_CLI_PATH=/opt/homebrew/lib/node_modules/@deveco/deveco-code/node_modules/@deveco/deveco-cli/cli.js
```

### HDC 找不到

HDC 随 HarmonyOS SDK 提供，不是单独的 npm 包。先安装 DevEco Studio 或 DevEco Command Line Tools，并在 SDK Manager 安装 SDK。项目会自动扫描：

- `~/Library/OpenHarmony/Sdk/<版本>/toolchains/hdc`
- `~/Library/Huawei/Sdk/<版本>/toolchains/hdc`
- DevEco Studio 的 SDK 目录

其他安装位置用：

```bash
pnpm cli config set hdc /path/to/hdc
# 或 export HDC_PATH=/path/to/hdc
```

配置写入 `$DSH_HOME/plugin-data/dsh-harmony/config.json`。DSH Desktop 从 GUI 启动时通常不会继承 shell 环境变量，优先使用 `config set`。

HDC 已找到但没有设备时，提示“连接设备或启动模拟器”；设备显示 `Unauthorized` 时，在设备上解锁并允许 USB 调试。只有完全没有 HDC 时才提示安装。

### 真机 `run` 报未签名

真机安装必须有签名。直接 `build` 不依赖 devecocli；签名和安装仍可先在 DevEco Studio 配置 `signingConfigs`，或使用可选后端：

```bash
export DEVECO_CLI_PATH=/opt/homebrew/lib/node_modules/@deveco/deveco-code/node_modules/@deveco/deveco-cli/cli.js
node "$DEVECO_CLI_PATH" auth login
node "$DEVECO_CLI_PATH" signature generate
```

未完成签名前，`build` 可以成功，但 `run` 会被真机拒绝。`run --apply` / `--hotreload` 仍会走 devecocli。

### `.dsh-test` 是什么

它是真机和构建验收产生的临时目录，已加入 `.gitignore`，可以删除：

```bash
rm -r .dsh-test
```
