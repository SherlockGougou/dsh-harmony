# 上游同步

## 上游矩阵

| 上游 | 同步方式 | 说明 |
|---|---|---|
| DSH | npm 版本升级 + 契约测试 | 不 fork 核心，只维护插件 |
| `@deveco/deveco-cli` | 精确版本 + smoke test | 可选后端契约 |
| `@deveco/deveco-cli-common` | 资产清单 + SHA-256 | SKILL、模板、arkts-check |
| `@deveco/deveco-cli-knowledgebase` | 资产清单 + SHA-256 | 1.3.12 起的文档和 FTS5 索引；上游声明 MIT |
| DevEco Code | 公开资产白名单 | 只同步允许复用的 Skill、MCP、文档 |

## 不做的事

- 不合并 DevEco Code 的整棵源码树。
- 不依赖 `@deveco-test/deveco-harness` 的私有内容。
- 不把 DevEco Studio/HDC 打包进产品。
- 不把 devecocli runtime 整体复制进插件；只保存可复用资产并记录来源。

## 版本矩阵

每次发布至少记录：

```text
DSH 版本
@dsh-harmony/dsh-plugin 版本
@dsh-harmony/core 版本
@dsh-harmony/harmony-docs 版本
@deveco/deveco-cli 版本
DevEco Studio / HDC 版本
macOS / Windows 平台
```

## 契约测试

稳定契约写在 [`contracts/harmony-capabilities.yaml`](../contracts/harmony-capabilities.yaml)：工具名、对应 `devecocli` 命令和超时。上游参数变化时优先改适配器，不改工具名。

准备一个真实 HarmonyOS 工程，固定覆盖：

1. `project` 识别和 bundleName 提取；
2. `devecocli build` 成功/失败；
3. `devecocli run --skip-build`；
4. `devecocli device list --format json`；
5. `devecocli ui screenshot` + 图片尺寸；
6. `devecocli log --tail`；
7. `devecocli docs search`；
8. `devecocli check arkts`。

离线搜索至少还要覆盖：

9. `docs search/read/catalog` 不启动 devecocli；
10. HDC `ready/no-device/unauthorized/not-installed` 状态；
11. 直接 `hvigor` build 和直接 `arkts-check.cjs`。

没有设备时，设备相关用例标记为 skipped，而不是伪造成功。

## 自动化

- Renovate/Dependabot 管 DSH 和 `devecocli` 的 npm 版本。
- 定时任务检查 DevEco Code 的 npm/GitCode 版本。
- `pnpm sync:deveco` 输出 npm 版本差异计划。
- `pnpm sync:deveco-assets --check` 校验当前资产与已安装上游是否一致。
- `pnpm sync:deveco-assets --write` 从 devecocli 的 common/knowledgebase 安装复制 `docs.zip`、`index.zip`、`SKILL.md`、`templates/` 和 `arkts-check.cjs`，写入 `manifest.json` 和 SHA-256。

1.3.12 的布局是 common + knowledgebase：

- `@deveco/deveco-cli-common`：`skills/deveco-cli/SKILL.md`、`templates/`、`src/resources/arkts-check.cjs`；
- `@deveco/deveco-cli-knowledgebase`：`docs.zip`、`index.zip`；
- 文档 ZIP 内路径为 `kb/source/<documentId>.md`，读取器同时兼容旧版 `<documentId>.md`。

## 离线文档资产

同步目录位于 `packages/harmony-docs/deveco/<deveco-cli-version>/`，包含：

```text
manifest.json
docs.zip
index.zip
SKILL.md
templates/
src/resources/arkts-check.cjs
```

`docs.zip` 和 `index.zip` 来自 `@deveco/deveco-cli-knowledgebase@1.3.12`；该 npm 包声明
MIT，`@deveco/deveco-cli-common@1.3.12` 的上游 `THIRD-PARTY-LICENSES` 也把
knowledgebase@1.3.12 列为 MIT。发布脚本会校验资产哈希并保留上游许可文本。

`manifest.json` 记录 docsZip/indexZip/search.db 哈希、`devecoCliVersion`、`docsVersion`、文档数、segment 数、catalog 映射，以及根命令和核心子命令的 help 文本（`toolHelp`）。运行时首次搜索会把本机 `search.db` 解压到 `$DSH_HOME/plugin-data/dsh-harmony/docs/<version>/`，之后直接复用。

首次同步可以从本机已安装的 `@deveco/deveco-cli`、`@deveco/deveco-cli-common`、`@deveco/deveco-cli-knowledgebase` 或 DevEco Code Desktop 的 `cli-runtime` 读取。许可与来源边界见 [licensing.md](licensing.md)。

## 私有 Harness 的处理

DevEco Code 的公开仓库里有部分 prompt 由 `@deveco-test/deveco-harness` 提供，公开包不能保证包含这些内容。对这些能力：

- 不复制实现；
- 用行为评测发现差异；
- 在本项目自己的 Skill/Agent preset 中重写规则；
- 如确需复用，单独确认授权和许可证。
