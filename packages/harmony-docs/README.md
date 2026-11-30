# @dsh-harmony/harmony-docs

HarmonyOS 离线文档、官方 Skill、模板和检查资产包。1.3.12 起内容来自
`@deveco/deveco-cli-common` + `@deveco/deveco-cli-knowledgebase`，由
`scripts/sync-deveco-assets.mjs` 同步并记录 SHA-256。上游 npm 包声明 MIT。

包含：

- `deveco/<version>/docs.zip`：完整 Markdown 文档（1.3.12 路径为 `kb/source/<documentId>.md`）；
- `deveco/<version>/index.zip`：FTS5 `search.db` 和构建元数据；
- `deveco/<version>/SKILL.md`：devecocli 官方 `deveco-cli` Skill；
- `deveco/<version>/templates/`：创建工程用的公开模板；
- `deveco/<version>/src/resources/arkts-check.cjs`：独立 ArkTS 检查脚本；
- `deveco/<version>/manifest.json`：版本、哈希、文档数、catalog 和命令 help 快照。

应用模板只包含上游 common 包提供的文本配置；`createProject()` 会为模板引用的
`background.png`、`foreground.png` 和 `startIcon.png` 写入透明占位图片，避免首次构建
因缺少 `$media` 资源失败。

运行时由 `@dsh-harmony/core` 读取，不启动 devecocli；首次搜索会把
`search.db` 解压到 `$DSH_HOME/plugin-data/dsh-harmony/docs/<version>/`。资产缺失或
损坏时，`harmony_docs_*` 会回退 devecocli。

```bash
pnpm sync:deveco-assets --check
pnpm sync:deveco-assets --write
```

许可证边界见仓库根目录 `THIRD_PARTY_NOTICES.md` 和本目录 `NOTICE`。`docs.zip` /
`index.zip` 来自声明 MIT 的 `@deveco/deveco-cli-knowledgebase@1.3.12`；本项目保留
上游许可文本和来源版本。
