# 许可证与资产边界

## 项目代码

DSH Harmony 自有代码使用根目录 `LICENSE` 中的 MIT 许可证。

## 随仓库和 Release 提供的上游资产

`packages/harmony-docs/deveco/<version>/` 中包含从
`@deveco/deveco-cli-common` 和 `@deveco/deveco-cli-knowledgebase` 同步的
`docs.zip`、`index.zip`、元数据、`SKILL.md`、模板和 `arkts-check.cjs`。这些文件的
许可信息见：

- `packages/harmony-docs/NOTICE`
- `packages/harmony-docs/THIRD_PARTY_LICENSES/MIT-Huawei.txt`
- `packages/harmony-docs/THIRD_PARTY_LICENSES/Apache-2.0.txt`
- `packages/harmony-docs/THIRD_PARTY_LICENSES/deveco-cli-common-THIRD-PARTY-LICENSES.txt`

模板中的部分 `.ets` 文件带有 Apache-2.0 文件头；这是上游文件的原始许可声明，不因
本项目整体采用 MIT 而改变。

`docs.zip` 和 `index.zip` 由 `@deveco/deveco-cli-knowledgebase@1.3.12` 发布，该 npm
包声明 MIT；`@deveco/deveco-cli-common@1.3.12` 的上游
`THIRD-PARTY-LICENSES` 也明确把 knowledgebase@1.3.12 列为 MIT。本项目原样保留这些
文件，并附带上游许可文本和来源版本。

华为官网和开发者服务条款对同一批文档可能另有使用约定。若要把这些文档从本项目中
单独抽出做商业再分发，建议先向华为确认适用条款。本文件不是法律意见。

## 自动检查

```bash
pnpm check:legal
pnpm package:plugin
```

`check:legal` 校验 `docs.zip` / `index.zip` 与 manifest 的 SHA-256 一致、上游
`THIRD-PARTY-LICENSES` 仍在，以及 npm 包包含这两个资产和许可文件。
`package:plugin` 在生成 Release tarball 时再次校验文件与哈希。
