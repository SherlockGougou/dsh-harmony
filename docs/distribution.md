# 发布与安装

## GitHub Release（推荐）

插件以单文件 tarball 发布。tarball 内已经包含
`@dsh-harmony/harmony-docs`，因此不需要 npm 发布，也不需要 workspace 安装。

```bash
pnpm check
pnpm build
pnpm package:plugin
```

产物：

- `packages/dsh-plugin/release/dsh-harmony.tgz`
- `packages/dsh-plugin/release/dsh-harmony.tgz.sha256`

发布到 GitHub Release：

```bash
git tag -a v0.1.0 -m 'dsh-harmony 0.1.0'
git push origin main v0.1.0
gh release create v0.1.0 \
  packages/dsh-plugin/release/dsh-harmony.tgz \
  packages/dsh-plugin/release/dsh-harmony.tgz.sha256 \
  --title 'v0.1.0' \
  --generate-notes
```

安装：

```bash
dsh plugin --profile desktop add \
  https://github.com/SherlockGougou/dsh-harmony/releases/latest/download/dsh-harmony.tgz
```

`latest/download/` 后面的文件名必须保持不带版本号；如果文件名包含版本号，
下一次发布会返回 404。插件市场条目使用固定 tag 的 URL，避免 `latest` 漂移。

`scripts/package-plugin-release.mjs` 会检查 `dist/index.js`、`dist/client.js`、
`dist/client/index.d.ts`，把 `packages/harmony-docs` 放入插件的
`node_modules/@dsh-harmony/harmony-docs`，写入 `bundledDependencies`，然后运行
`npm pack`。tarball 会校验 `cordis.patch.yml`、两个 Skill、离线文档、索引、模板、
`arkts-check.cjs` 和上游许可文件，并校验文档 ZIP 与 manifest 的 SHA-256。

## 包

| 包 | 用途 | 运行时依赖 |
|---|---|---|
| `@dsh-harmony/harmony-docs` | 离线文档、索引、SKILL、模板、arkts-check | 无 |
| `@dsh-harmony/core` | 鸿蒙能力库 | `json5`、`adm-zip`、`@dsh-harmony/harmony-docs` |
| `@dsh-harmony/cli` | 终端 CLI | `@dsh-harmony/core`、`@dsh-harmony/harmony-docs`、`commander` |
| `@dsh-harmony/dsh-plugin` | DSH host + client 插件 | `@dsh-harmony/harmony-docs`、`adm-zip`；DSH/React 由宿主提供 |

`@dsh-harmony/dsh-plugin` 的 host bundle 已经把 `core` 打包进去，因此安装插件时不需要单独安装 `@dsh-harmony/core`；离线文档通过 `@dsh-harmony/harmony-docs` 随 Release tarball 安装，约 50 MB。

## 插件清单

`packages/dsh-plugin/package.json` 必须同时保留：

```json
{
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-ui-conversation",
        "@deepseek-ai/dsh-client-ui-session",
        "@deepseek-ai/dsh-client-ui-renderer",
        "@deepseek-ai/dsh-client-ui-slots"
      ]
    }
  },
  "exports": {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
    "./client": { "types": "./dist/client/index.d.ts", "default": "./dist/client.js" },
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  }
}
```

## 本地安装

```bash
pnpm build
dsh plugin --profile desktop add "$PWD/packages/dsh-plugin"
```

安装后在 DSH Plugins 页面启用。因为本地使用 `link:`，修改代码后只需 `pnpm build`，再关闭/启用插件或重启 DSH。

本地链接会出现 pnpm 的 peerDependencies 警告；peer 由 DSH 运行时提供，不是缺失依赖。发布 npm 包后不会出现链接警告。

本地链接时 `@dsh-harmony/harmony-docs` 由仓库 workspace 提供；从 npm 安装插件时它会作为依赖自动安装。

## npm 发布（可选）

建议先发布 `harmony-docs`，再发布 `core`、`cli`，最后发布 `dsh-plugin`：

```bash
pnpm --filter @dsh-harmony/harmony-docs publish --access public
pnpm --filter @dsh-harmony/core publish --access public
pnpm --filter @dsh-harmony/cli publish --access public
pnpm --filter @dsh-harmony/dsh-plugin publish --access public
```

发布前：

```bash
pnpm check
pnpm build
cd packages/dsh-plugin && npm pack --dry-run
```

检查 tarball 至少包含：

- `dist/index.js`
- `dist/client.js`
- `dist/client/index.d.ts`
- `cordis.patch.yml`
- `skills/`
- `README.md`
- `package.json` 中的 `@dsh-harmony/harmony-docs` 依赖

`@dsh-harmony/harmony-docs` tarball 需要包含：

- `index.js`
- `index.d.ts`
- `deveco/<version>/manifest.json`
- `deveco/<version>/SKILL.md`
- `deveco/<version>/docs.zip`
- `deveco/<version>/index.zip`
- `deveco/<version>/templates/`
- `deveco/<version>/src/resources/arkts-check.cjs`
- `NOTICE` 和 `THIRD_PARTY_LICENSES/`

## DSH 版本

- `peerDependencies` 固定当前验证过的 DSH 版本；
- `engines.dsh` 声明插件兼容范围；
- 升级 DSH 后重新构建并跑 `pnpm check`；
- 在 DSH Desktop/Web 中重新加载插件，确认 host 与 client 都能加载；
- 运行 `dsh-harmony doctor --json`，确认 `docs.available` 为 true。

## 用户安装

发布后用户可以通过 DSH Plugins 页面安装：

```bash
dsh plugin --profile desktop add @dsh-harmony/dsh-plugin
```

然后重启 DSH Desktop，或关闭/启用插件。

## 许可证与品牌

本项目 MIT。DSH 是 MIT，但 “DeepSeek Harness” 是 DeepSeek 商标；产品名称和宣传应使用 “built on DSH / compatible with DSH” 等描述。DevEco Studio、HDC 由用户自行安装并遵守华为条款。
