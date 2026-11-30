# Third-party notices

This project depends on the following open-source projects. Their licenses and
notices remain with their respective copyright holders.

| Project | License | Use |
|---|---|---|
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | MIT | Agent runtime, plugin SDK, tool pipeline |
| [@deveco/deveco-cli](https://www.npmjs.com/package/@deveco/deveco-cli) | MIT | 可选后端：auth、signature、emulator、apply/hotreload |
| [@deveco/deveco-cli-common](https://www.npmjs.com/package/@deveco/deveco-cli-common) | MIT | SKILL、模板、`arkts-check.cjs` 的上游来源 |
| [@deveco/deveco-cli-knowledgebase](https://www.npmjs.com/package/@deveco/deveco-cli-knowledgebase) | MIT | `docs.zip` 和 FTS5 `index.zip` 的上游来源 |
| [adm-zip](https://github.com/cthackers/adm-zip) | MIT | 读取 `docs.zip` / `index.zip` |
| [Commander.js](https://github.com/tj/commander.js) | MIT | CLI command parsing |
| [JSON5](https://github.com/json5/json5) | MIT | Parsing `build-profile.json5` and `app.json5` |
| [Vitest](https://github.com/vitest-dev/vitest) | MIT | Tests |
| [TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 | Build tooling |

`packages/harmony-docs` 中部分应用模板带有 Apache-2.0 文件头；完整许可文本和上游
MIT 文本位于 `packages/harmony-docs/THIRD_PARTY_LICENSES/`。

`docs.zip` 和 `index.zip` 来自 `@deveco/deveco-cli-knowledgebase@1.3.12`，该 npm 包
声明 MIT；`@deveco/deveco-cli-common@1.3.12` 的上游 `THIRD-PARTY-LICENSES` 也把
knowledgebase@1.3.12 列为 MIT。本项目原样保留这两个文件，并附带上游许可和来源版本。
华为官网/开发者服务条款可能对同一批文档另有约定；单独做商业再分发前建议向华为确认。

本项目的 MIT 许可证只覆盖 DSH Harmony 自有代码，不覆盖上述第三方内容。

DevEco Studio, HDC, HarmonyOS SDK and the devecocli runtime are not bundled by
this project. Users must install them separately and comply with Huawei's terms.

`DeepSeek Harness` is a trademark of DeepSeek. This project is independent and
does not claim official endorsement.
