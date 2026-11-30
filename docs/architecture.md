# 架构

## 目标

把 HarmonyOS 开发能力做成 DSH 的插件，而不是再造一个 Agent 内核。通用能力交给 DSH，鸿蒙领域能力留在本项目。

```text
┌─────────────────────────────────────────────┐
│ DSH Desktop / Web / Headless                │
│ 会话、模型、工具管线、权限、沙箱、插件管理 │
└──────────────────────┬──────────────────────┘
                       │ ctx.tools / ctx.skills / ctx.slots
┌──────────────────────▼──────────────────────┐
│ @dsh-harmony/dsh-plugin                     │
│ host：harmony_* 工具、Skill、/harmony/device│
│ client：右侧设备面板、刷新取帧、保存/复制/附加 │
└──────────────────────┬──────────────────────┘
                       │
┌──────────────────────▼──────────────────────┐
│ @dsh-harmony/core                           │
│ 工程识别、HDC 探针、hvigor/ohpm、本地文档  │
│ ArkTS 检查、可选 devecocli 后端             │
└──────────────────────┬──────────────────────┘
          ┌────────────┴────────────┐
          │                         │
┌─────────▼─────────┐   ┌───────────▼──────────┐
│ harmony-docs 资产 │   │ DevEco Studio / CLT  │
│ docs/index/SKILL  │   │ node/hvigor/ohpm/HDC │
└───────────────────┘   └───────────┬──────────┘
                                    │ 可选回退
                         ┌──────────▼──────────┐
                         │ devecocli 1.3.12    │
                         └─────────────────────┘
```

## 边界

- 不复制 hvigor、ohpm、hdc 的实现。
- 不把 DevEco Code 的私有 Harness 作为运行时依赖。
- 不把 HDC 的原始命令直接暴露给模型；工具层负责设备、bundle 和路径校验。
- 文档、设备、应用生命周期、日志、UI、构建、ArkTS/CodeLinter/API 检查和工程创建优先使用离线资产或本地工具链；`devecocli` 只作为可选回退。
- 不把 devecocli runtime、DevEco Studio、HDC 或 HarmonyOS SDK 打进插件；只打包上游声明 MIT 的文档、SKILL、模板和检查脚本。

## 包职责

| 包 | 职责 |
|---|---|
| `packages/core` | 纯 TypeScript 能力层，可被 CLI、DSH 插件、未来 MCP server 复用 |
| `packages/cli` | 无 DSH 依赖的命令行入口，便于诊断和自动化 |
| `packages/dsh-plugin` | DSH host 工具/路由 + browser client 右侧设备面板 + Skill |
| `packages/harmony-docs` | 离线 HarmonyOS 文档、FTS5 索引、官方 SKILL、模板和 `arkts-check.cjs` |

## 设备截图链路

```text
会话头“设备”入口
  → 右侧栏 sidebar.right.pane.tab
  POST /harmony/device/list
  POST /harmony/device/preview（返回本次截图字节）
  GET  /harmony/device/awake
  POST /harmony/device/awake
  GET  /harmony/device/image
        ↓
@dsh-harmony/core
  hdc snapshot_display + file recv
  失败回退 devecocli ui screenshot
        ↓
$DSH_HOME/plugin-data/dsh-harmony/screenshots/previews/
  每设备一帧，整个目录最多 8 帧
        ↓
保存 / 复制 / conversation.createDrafts + inputActions.addAttachments
        ↓
Composer 附件 chip
```

## 后续扩展

- `packages/harmony-mcp`：把 `core` 暴露为 MCP server，供其他 Agent 复用。
- 文档资产增量同步和版本差异报告。
- `auth login`、`signature generate`、`emulator`、`verify` 保留为 devecocli/DevEco 强耦合能力；其余高频命令继续评估直接实现。
- `apps/desktop`：自有品牌 Electron 壳，仅在需要独立品牌和原生能力时引入。
- 截图历史库、设备设置页。
