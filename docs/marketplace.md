# DSH 插件市场收录

## 收录链路

DSH 社区插件市场 `dshmarket` 不直接扫描本仓库。它的目录来自
[`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)，
每天刷新到 `awesome-dsh-plugin.com/plugins.json` 和 npm 上的
`dsh-plugin-catalog`。收录需要同时满足：

1. GitHub 仓库公开；
2. 仓库有 `dsh-plugin` topic；
3. 根包或子包在 `package.json` 中声明 `dsh.bundle`，并有对应的
   `cordis.patch.yml`；
4. 仓库创建满 1 天，且包含真实可用代码；
5. 在 `awesome-dsh-plugin` 的 `data/plugins/` 中新增一个条目并通过 PR 审核。

本仓库同时带有 `dsh`、`dsh-plugins`、`deepseek-harness`、`harmonyos`、`arkts`
等辅助 topic。`dsh-plugin` 是市场检查的硬性 topic，不能删除。

## GitHub 发布

插件以单文件预构建 tarball 发布，tarball 内自带轻量
`@dsh-harmony/harmony-docs`，不要求 npm 发布或 workspace 安装。发布标签使用
`v<version>`，例如 `v0.1.0`。

```bash
pnpm build
pnpm package:plugin
gh release create v0.1.0 \
  packages/dsh-plugin/release/dsh-harmony.tgz \
  packages/dsh-plugin/release/dsh-harmony.tgz.sha256 \
  --title 'v0.1.0' \
  --generate-notes
```

安装：

```bash
dsh plugin --profile desktop add -w \
  https://github.com/SherlockGougou/dsh-harmony/releases/latest/download/dsh-harmony.tgz
```

`latest/download/` 后面的文件名必须保持不带版本号；否则下一次发布会返回 404。

## 市场条目

一条插件一个 YAML 文件，路径为
`data/plugins/SherlockGougou__dsh-harmony--packages-dsh-plugin.yml`：

```yaml
url: https://github.com/SherlockGougou/dsh-harmony/tree/main/packages/dsh-plugin
name: SherlockGougou/dsh-harmony#dsh-plugin
category: dev
tarball: https://github.com/SherlockGougou/dsh-harmony/releases/download/v0.1.0/dsh-harmony.tgz
description:
  en: HarmonyOS development for DSH with HDC device discovery, screenshots, UI automation and logs, hvigor/ohpm builds, ArkTS checks, offline documentation search, and a right-sidebar device panel.
  zh: 为 DSH 提供 HarmonyOS 开发能力：HDC 设备发现、截图、UI 自动化与日志，hvigor/ohpm 构建，ArkTS 检查，离线文档搜索，以及右侧栏设备面板。
```

提交到 `awesome-dsh-plugin` 前先运行条目校验：

```bash
npm ci
node scripts/generate-readme.mjs
```

仓库创建不满 1 天时，年龄检查会先失败；上游脚本会自动重跑，约 24 小时后清除。
不需要增加空提交、重复推送或重开 PR。
