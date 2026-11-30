# Upstream manifest

`manifest.json` 记录本项目验证过的上游版本，不是自动升级目标。

## 规则

- `@deveco/deveco-cli`：可选后端契约；auth、signature、emulator、apply/hotreload 需要它。
- `@deveco/deveco-cli-common`：SKILL、模板和 `arkts-check.cjs` 的来源；`@deveco/deveco-cli-knowledgebase`：1.3.12 起的文档和索引来源。用 `pnpm sync:deveco-assets --write` 同步。
- `@deveco/deveco-code`：参考实现和公开资产来源，不作为运行时依赖。
- `@deepseek-ai/dsh` / `@deepseek-ai/dsh-tools`：插件 SDK 和 Agent 底座，升级前跑插件加载和工具契约测试。
- 不把 `@deveco-test/deveco-harness` 的私有内容写入本目录。

## 更新

```bash
pnpm sync:deveco
pnpm sync:deveco --write
pnpm sync:deveco-assets --write
pnpm sync:deveco-assets --check
```

`sync:deveco` 只更新版本清单；`sync:deveco-assets` 更新文档资产和 SHA-256 manifest。更新后仍然需要人工确认许可证、公开资产范围和真实设备测试。
