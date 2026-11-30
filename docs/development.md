# 开发指南

## 构建流水线

`pnpm build` 依次执行：

1. `tsc -b`：构建 `core`、`cli`，并为 `dsh-plugin` 生成声明文件；
2. `esbuild src/index.ts`：把 host 入口和 `@dsh-harmony/core` 打包成 `dist/index.js`；
3. `node scripts/build-client.mjs`：把 browser client 打包成 `dist/client.js`，并包装为 `window.__ModuleLoader__.load({...})`。

`packages/dsh-plugin/tsconfig.json` 使用 `emitDeclarationOnly`，避免 `tsc` 覆盖 esbuild 产出的 JS。

## Host 入口

`packages/dsh-plugin/src/index.ts` 负责：

- `inject = ["tools", "skills"]`；
- 注册 29 个 `harmony_*` 工具；
- 加载 `skills/harmony-device`、`skills/harmony-arkts`；
- 通过 `ctx.inject(["webServer"], ...)` 条件注册设备 HTTP 路由。

新增 host 能力时，不要把业务逻辑写进 `apply()`；先放进 `packages/core`，再在工具层做参数映射和错误转换。

项目相关工具的默认目录必须取 `exec.agent.session.header.cwd`；只有没有 agent 上下文时才回退到
`process.cwd()`。DSH 是单进程多会话，直接使用 `process.cwd()` 会把操作落到 DSH 启动目录。

## 命令执行

`packages/core/src/command.ts` 在 POSIX 上用独立进程组启动子进程。超时或取消时先向整组发送
`SIGTERM`，1.5 秒后发送 `SIGKILL`，并在宽限期结束后主动结束调用；不能只等 `close`，因为
`devecocli` 的包装器会让孙进程继承 stdout/stderr，管道未关闭时 `close` 可能永远不触发。

## 工具链分层

| 层 | 入口 | 说明 |
|---|---|---|
| 离线知识 | `packages/harmony-docs` + `core/src/docs.ts` | `node:sqlite` 查 FTS5，`adm-zip` 读 docs.zip；资产缺失时回退 devecocli |
| HDC | `core/src/hdc.ts` | `hdcProbe`、设备列表、截图、UI layout/click/text、hilog |
| 设备应用 | `core/src/device-control.ts` | 设备详情、应用列表/信息/生命周期、工程内 HAP/HSP 安装 |
| UI 选择器 | `core/src/ui-selector.ts` | focused-window 布局扁平化、selector 解析/匹配、find/wait 轮询 |
| UI 动作 | `core/src/ui-actions.ts` | 坐标/selector 点击和输入、双击/长按/滑动/拖拽/方向滑动/按键 |
| hvigor/ohpm | `core/src/hvigor.ts` | 直接构建和清理，使用 DevEco Studio/CLT 的 node、hvigor、ohpm、SDK |
| ArkTS | `core/src/arkts.ts` | 直接调用内置 `arkts-check.cjs` |
| 质量检查 | `core/src/quality.ts` | 直接调用 Studio/CLT 的 CodeLinter 和 apiscan |
| 工程创建 | `core/src/create.ts` | 复制内置模板、写入 bundleName/设备类型/SDK |
| devecocli | `core/src/deveco-cli.ts` | 可选后端：auth、signature、emulator、apply/hotreload 等 |

新能力优先落到直接工具链层；只有与华为账号、DevEco Studio 插件或后台协议强耦合时才使用 devecocli。

## 设备 HTTP 路由

`src/routes.ts` 注册：

- `POST /harmony/device/list`
- `POST /harmony/device/capture?device=<serial>`
- `POST /harmony/device/preview?device=<serial>`
- `GET /harmony/device/awake?device=<serial>`
- `POST /harmony/device/awake?device=<serial>&enabled=true|false`
- `GET /harmony/device/image?path=<absolute-path>`

约束：

- 截图目录为 `$DSH_HOME/plugin-data/dsh-harmony/screenshots/`；
- `preview` 在截图画面子目录中按设备覆盖 `*.latest.png|jpeg`，只保留一帧，整个目录最多 8 帧；先写临时文件，成功后再替换稳定路径（POSIX 为原子 rename，Windows 目标已存在时使用备份回退）；
- 每次预览会清理超过 10 分钟的 `.tmp-*` 和 `*.backup-*`，并保留当前进程正在写入的临时文件；时间门槛避免多个共享 `DSH_HOME` 的进程互删活动文件；
- `preview` 响应直接携带本次截图的 base64 字节，避免路径被并发刷新覆盖后读到另一帧；客户端的保存、复制、附加都使用该 Blob；
- `image` 路由必须 `realpath` 后校验路径位于截图目录内，并用 `lstat` 拒绝符号链接；
- `harmony_screenshot` 的 `output` 必须位于截图目录；相对路径相对截图目录解析；
- 返回 `{ ok: true, value }` 或 `{ ok: false, error }`；
- 设备列表和截图默认 HDC 优先；HDC 不可用时才回退 devecocli；
- 截图失败要保留 HDC 和 devecocli 两条链路的原因；
- 充电保持亮屏只走 HDC：读取 BatteryService，并在接入电源时覆盖屏幕熄屏时间；拔电、关闭开关或插件卸载时执行恢复；
- 不要在该路由暴露任意文件读取。

## Client 右侧设备面板

`src/client/index.ts` 使用 DSH 右侧栏扩展点：

- `ctx.sidebarRightTabs.register()` 注册 `harmony-device` tab 类型和引导入口；
- `sidebar.right.pane.tab` 注册面板正文；
- `sidebar.right.pane.tab.title` 注册带设备图标的 tab 标题；
- `conversation.session.header.actions` 注册会话头“设备”入口，点击时调用
  `ctx.sidebarRight.openTabIn(sessionId, "harmony-device")`。

面板是 session 作用域，组件收到 `sessionId`、`inputActions`、`useTabInfo` 和注册时注入的
`attachScreenshot`。tab 类型设置 `keepMounted: true`，切换 tab 或收起右侧栏时不会丢弃当前帧。
右上角刷新会先重新扫描设备，再调用 `preview` 抓取一帧；客户端只保留当前预览的 Blob 和
Object URL，替换或卸载时主动释放旧 URL。
保存、复制、附加的成功提示使用绝对定位吐司，约 2.8 秒自动消失，不进入文档流；错误提示仍保留为
可读的持久告警。

“充电时保持亮屏”由 host 侧 `ChargingAwakeManager` 管理。当前 HarmonyOS 7.0 没有可脚本化的系统级
“充电时常亮”开关，因此插件每 15 秒读取电池接入状态：接入电源时执行
`power-shell timeout -o 2147483647`，拔电时执行 `power-shell timeout -r`。关闭开关和插件卸载都会
主动恢复；DSH 重启后首次查询设备状态也会清理残留覆盖。

`dsh.client.inject` 必须包含 `@deepseek-ai/dsh-client-ui-sidebar-right`；只写 service 名称不够。
不要把设备 UI 再挂到 `conversation.input.dock`，否则会重新占用 Composer 上方空间。

保存、复制、附加流程：

```text
刷新 → POST preview（返回本次截图字节）→ Blob → Object URL 预览
保存 → Blob 下载为带时间戳的图片
复制 → Blob 转 PNG → navigator.clipboard.write
附加 → new File(Blob)
     → conversation.createDrafts(sessionId, [file], true)
     → inputActions.addAttachments(draftIds)
```

不要直接调用 Composer DOM，也不要伪造 `DraftAttachmentId`。`DraftAttachmentId` 由 Conversation 服务创建。

Client 的 `fetch` 使用文档相对路径（`harmony/device/...`），因为 DSH 可能部署在子路径下；不要写死端口或 `127.0.0.1`。

## DSH 本地调试

安装到 DSH Desktop profile：

```bash
pnpm build
dsh plugin --profile desktop add "$PWD/packages/dsh-plugin"
```

修改插件后：

1. `pnpm build`；
2. 在 DSH Plugins 页面关闭再启用插件；
3. 如果 client bundle 没刷新，重启 DSH Desktop；
4. 点击会话头“设备”，确认右侧栏打开“HarmonyOS 设备”面板。

DSH 的插件操作日志：

```text
~/Library/Application Support/@deepseek-ai/dsh-desktop/plugin-operations/operations.jsonl
```

profile：

```text
~/.dsh/profiles/desktop/
```

## 新增 DSH 工具

```ts
ctx.tools.register(defineTool({
  name: "harmony_example",
  description: "...",
  parameters: { project: { type: "string" } },
  output: { schema: { type: "json" }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
  async execute(args, exec) {
    return await buildDirect({ project: args.project, signal: exec.signal })
  },
}))
```

要求：

- 参数 schema 与实际输入一致；
- 把 `exec.signal` 传到长任务；
- 错误让 DSH 统一归一化，不要吞掉；
- 工具名写入 `contracts/harmony-capabilities.yaml`。

## 常见问题

| 现象 | 处理 |
|---|---|
| `cannot get property "skills" without inject` | `inject` 增加 `skills` |
| DSH 看不到“设备”入口 | 确认 `dsh.client` 声明包含 `dsh-client-ui-sidebar-right`、`dist/client.js` 存在，重新启用插件 |
| 面板打开但接口 404 | host 插件未加载 `webServer` 路由，检查 host 侧 |
| 截图附加失败 | 确认 `inputActions.addAttachments` 返回 true，且当前会话未处于提交中 |
| `devecocli` 找不到 | 只有可选后端需要；设置 `DEVECO_CLI_PATH`，或安装 DevEco Code |
| HDC 找不到 | 安装 DevEco Studio/CLT，运行 `dsh-harmony config set hdc <path>` 或设置 `HDC_PATH` |
| 文档资产不可用 | 运行 `pnpm sync:deveco-assets --write`，或设置 `DSH_HARMONY_DOCS_ROOT` |

## 上游升级

1. 修改 `peerDependencies` / `engines.dsh` 前先读 DSH 升级说明；
2. 运行 `pnpm sync:deveco`；
3. 运行 `pnpm sync:deveco-assets --write`，再运行 `pnpm check:deveco-assets`；
4. 跑 `pnpm check`；
5. 在 DSH 中重新加载插件；
6. 更新 `upstream/manifest.json`、README、CHANGELOG。
