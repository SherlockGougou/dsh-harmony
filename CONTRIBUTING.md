# 贡献指南

## 环境

- Node.js >= 24.22.3
- pnpm >= 11（仓库当前使用 pnpm 12 生成 lockfile）
- 真机/模拟器验收需要 DevEco Studio、HarmonyOS SDK 和 HDC
- DSH Desktop 或 `@deepseek-ai/dsh` CLI

## 本地开发

```bash
cd dsh-harmony
pnpm install
pnpm build
pnpm test
```

只验证 CLI：

```bash
pnpm cli doctor
pnpm cli device list
pnpm cli device screenshot ./shots
```

把插件链接到本机 DSH Desktop 的 `desktop` profile：

```bash
dsh plugin --profile desktop add "$PWD/packages/dsh-plugin"
```

之后每次修改代码：

```bash
pnpm build
```

在 DSH Plugins 页面关闭再启用 `@dsh-harmony/dsh-plugin`，或重启 DSH Desktop。插件通过 `link:` 安装时不需要重新 `plugin add`。

## 代码地图

| 路径 | 职责 |
|---|---|
| `packages/core/src` | 命令执行、HDC 探针、hvigor/ohpm、工程识别、截图、文档、ArkTS 检查、错误 |
| `packages/cli/src` | `dsh-harmony` 命令入口 |
| `packages/dsh-plugin/src/index.ts` | DSH host：工具、Skill 注册 |
| `packages/dsh-plugin/src/routes.ts` | `/harmony/device/*` host 路由 |
| `packages/dsh-plugin/src/client/index.ts` | Composer 设备条、截图预览、附加附件 |
| `packages/harmony-docs` | 离线文档、FTS5 索引、官方 SKILL、模板、`arkts-check.cjs` |
| `scripts/sync-deveco-upstream.mjs` | 上游 npm 版本检查 |
| `scripts/sync-deveco-assets.mjs` | 离线资产同步与 SHA-256 校验 |
| `contracts/` | 工具、直接工具链和可选 devecocli 的稳定契约 |
| `docs/real-device-test.md` | 真机验收记录 |

## 添加功能

### 新工具

1. 在 `packages/core` 增加可复用能力，保留明确错误码。
2. 在 `packages/dsh-plugin/src/index.ts` 用 `defineTool` 注册工具。
3. 更新 `contracts/harmony-capabilities.yaml`、`docs/quickstart.md`、`CHANGELOG.md`。
4. 加 Vitest；没有设备时只测命令构造/解析/错误映射。
5. 优先实现直接 HDC/hvigor/离线路径；只有强耦合能力才使用 devecocli。

### 新设备 UI

1. host 路由放在 `src/routes.ts`，必须做路径边界校验。
2. client 优先挂到 `conversation.input.dock`；附件必须走 Conversation 的 `createDrafts` + `inputActions.addAttachments`。
3. 不要直接操作 Composer DOM，也不要写死本机端口。
4. 完成后在 DSH 中手动验证设备条、截图和附加流程。

### 新 Skill

1. 在 `packages/dsh-plugin/skills/<name>/SKILL.md` 增加内容。
2. 在 `src/index.ts` 的 `registerSkills` 增加元数据。
3. 更新 `docs/roadmap.md` 和 DSH 使用说明。

## 提交前检查

```bash
pnpm check
pnpm build
pnpm check:deveco-assets
```

涉及设备/DSH 的改动，再补：

```bash
pnpm cli doctor
pnpm cli device list
pnpm cli device screenshot ./shots
```

以及在 DSH Desktop 中：

- 插件开关为启用；
- 会话 Composer 出现“HarmonyOS 设备”条；
- 截图预览可加载；
- 附加后 Composer 出现 `device-*.png` 附件。

## 许可证与品牌

本项目使用 MIT。DSH 是 DeepSeek 的 MIT 项目，但 “DeepSeek Harness” 是商标；不要用官方品牌暗示背书。DevEco Studio、HDC 由用户自行安装并遵守华为条款。
