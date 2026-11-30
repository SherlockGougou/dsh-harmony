# AGENTS.md — dsh-harmony

本文件适用于 `dsh-harmony/` 子项目。根目录 `AGENTS.md` 仍然适用；两者冲突时，本文件只对本目录的工程细节做更具体的约束。

## 项目定位

- 这是基于 DeepSeek Harness（DSH）的 HarmonyOS 插件项目，不是新的 Agent 内核。
- `packages/core` 是可被 CLI、DSH 插件、未来 MCP server 复用的纯 TypeScript 能力层。
- `packages/cli` 不依赖 DSH，负责诊断和自动化。
- `packages/dsh-plugin` 是薄适配层：host 工具、Skill、HTTP 设备路由，以及 browser client 设备条。
- `packages/harmony-docs` 保存可离线使用的文档、FTS5 索引、官方 SKILL、模板和 ArkTS 检查脚本。
- 本地 HDC、hvigor、ohpm 和 DevEco Studio/CLT 是首选工具链；`devecocli` 是可选后端，只用于 auth、signature、emulator、apply/hotreload 等强耦合能力。

## 常用命令

```bash
pnpm install
pnpm build          # tsc + host esbuild + client esbuild
pnpm test           # vitest
pnpm check          # typecheck + test
pnpm cli doctor
pnpm cli device list
pnpm sync:deveco
pnpm sync:deveco-assets --check
```

`pnpm build` 必须同时生成：

- `packages/dsh-plugin/dist/index.js`：DSH host 入口；
- `packages/dsh-plugin/dist/client.js`：DSH Web Client bundle；
- `packages/dsh-plugin/dist/client/index.d.ts`：client 声明。

## 硬约束

### 上游与许可证

- 不 fork DSH 核心；通过公开的 `ctx.tools`、`ctx.slots`、`ctx.webServer`、`mcp-manager` 等扩展点接入。
- 不复制 `@deveco-test/deveco-harness` 的私有 prompt/Skill；需要时基于公开文档和 `devecocli` 自建。
- 不打包 DevEco Studio、HDC 或 HarmonyOS SDK；只调用用户已安装的工具链。
- 不把 devecocli runtime 整体复制进插件；可以按清单同步可再分发的文档、索引、SKILL、模板和检查脚本，并保留来源、版本和 SHA-256。
- 再分发华为文档前确认上游条款；`THIRD_PARTY_NOTICES.md` 必须记录来源。
- DSH 的版本要求写在 `peerDependencies` 和 `engines.dsh` 中；升级前跑契约测试。

### 服务注入

- Cordis 的 service 必须出现在 `inject` 中才能访问。**不要出现 `cannot get property "skills" without inject`**：
  - host 插件需要 `ctx.tools`、`ctx.skills` 时，`inject` 必须同时包含 `tools`、`skills`；
  - client 插件需要 `slots`、`conversation` 时，`inject` 必须同时包含它们；
  - 可选服务用 `ctx.inject([...], ...)` 包起来，不要直接读取未声明的属性。

### DSH host / client 双端

- host 入口：`packages/dsh-plugin/src/index.ts`，注册工具、Skill、`/harmony/device/*` 路由。
- client 入口：`packages/dsh-plugin/src/client/index.ts`，注册 `conversation.input.dock` 设备条。
- `package.json` 同时声明 `dsh.bundle` 和 `dsh.client`；client bundle 必须由 `scripts/build-client.mjs` 包装成 `window.__ModuleLoader__.load({...})`，不能直接输出裸 ESM。
- client 中只通过 `fetch` 访问本插件的相对路由（如 `harmony/device/list`），不要写死 `127.0.0.1` 或绝对 URL。

### 设备与截图

- 截图文件统一放在 `$DSH_HOME/plugin-data/dsh-harmony/screenshots/`（默认 `~/.dsh/...`）。
- `/harmony/device/image` 只能读取上述目录内的文件；必须做路径规范化与目录边界校验。
- 设备/截图优先本地 HDC，失败才回退 `devecocli`；错误信息要同时保留两条链路的上下文。
- 必须区分 `not-installed`、`no-device`、`unauthorized`、`ready`；未安装时给出安装与配置指引，不要把所有失败都报成“没有设备”。
- HDC 配置写入 `$DSH_HOME/plugin-data/dsh-harmony/config.json`，支持 `hdcPath`、`devecoHome`、`sdkPath`、`devecocliPath`；`HDC_PATH` 优先级最高。
- 不要把原始 `hdc` 作为新的无约束工具暴露给模型。新增 HDC 工具前必须校验设备、bundleName、本地/设备路径和权限。
- 离线文档工具只允许读取资产包和截图目录内的文件；`documentId` 必须拒绝绝对路径和 `..`。
- 设备条截图后，通过 `conversation.createDrafts(sessionId, [file], true)` 创建 draft，再用 `inputActions.addAttachments(ids)` 附加到 Composer；不要直接改 Composer DOM。

### 测试

- 修改 parser、命令适配、工程识别、路径校验、DSH 工具注册时，必须补/更新 Vitest。
- 修改离线文档、HDC 探针、hvigor/ohpm、ArkTS 检查时，必须有对应单元测试；真实工具链只用于 smoke，不在测试中伪造成功。
- 设备相关测试没有真实设备时只能标记 skipped，不能伪造 `Connected`、截图尺寸或成功结果。
- 修改 client bundle 后至少跑一次 `pnpm build`，并确认 `dist/client.js` 存在且包含 `window.__ModuleLoader__.load`。
- 修改 host 路由或 client 设备条后，要在真实 DSH Desktop/Web 中验证：
  - 插件启用；
  - 设备条出现；
  - “截图”后预览可加载；
  - “附加到对话”后 Composer 出现附件。
- 真机验收记录更新到 `docs/real-device-test.md`；不要把 `.dsh-test/` 或截图产物提交。

### 文档与发布

- 行为变化同步更新 `README.md`、`docs/quickstart.md`、`docs/development.md`、`docs/roadmap.md`，并在 `CHANGELOG.md` 记录。
- 版本升级前确认 `upstream/manifest.json`、`contracts/harmony-capabilities.yaml`、`packages/harmony-docs/deveco/<version>/manifest.json` 和 DSH peer 版本一致。
- 升级 devecocli 文档/工具能力时运行 `pnpm sync:deveco-assets --write`，再运行 `pnpm sync:deveco-assets --check`；不要手改 `docs.zip`、`index.zip` 或资产 manifest。
- 不手改 `dist/`、`node_modules/`、`pnpm-lock.yaml` 之外的生成文件；`dist/` 由构建生成。

## 完成定义

一次改动完成至少满足：

1. `pnpm build` 通过；
2. `pnpm test` 通过；
3. 涉及 DSH client 时，client bundle 生成并可在 DSH 加载；
4. 涉及真机/工具链时，有对应真机或明确 skipped 的验收记录；
5. 相关文档和 CHANGELOG 已更新。
