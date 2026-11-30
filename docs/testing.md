# 测试指南

## 分层

| 层 | 覆盖 | 命令/方式 |
|---|---|---|
| 单元测试 | 解析、工程识别、路径、命令执行、错误映射 | `pnpm test` |
| 适配器测试 | fake HDC/devecocli、直接 hvigor、arkts-check、离线文档 | `packages/core/test` |
| UI 动作测试 | selector、find/wait、坐标/selector 点击输入、手势、按键 | `packages/core/test/ui-*.test.ts` |
| 设备/应用测试 | 设备详情、应用列表/信息、生命周期、安装路径和确认边界 | `packages/core/test/device-control.test.ts` |
| 质量/创建测试 | CodeLinter、apiscan、模板创建和图标补齐 | `packages/core/test/quality.test.ts`、`create.test.ts` |
| DSH 注册测试 | fake Context 验证工具/Skill 注册和工具执行 | `packages/dsh-plugin/test` |
| DSH 加载验收 | 真实 DSH Desktop/Web 插件开关、右侧设备面板、附件 | 手动 |
| 真机验收 | 设备发现、截图、UI layout/find/gesture、应用信息、日志 | `docs/real-device-test.md` |
| 工程构建 | 隔离 HarmonyOS 工程直接 `check arkts`、`build` | `docs/real-device-test.md` |

## 命令

```bash
pnpm test
pnpm test:watch
pnpm check
pnpm build
```

`vitest.config.ts` 关闭测试文件并行：进程树、HDC 和构建适配器都会启动真实子进程，并行会互相抢占调度窗口。

插件的真实文档包测试使用仓库内 `packages/harmony-docs/deveco/1.3.12` 的离线资产；
缺失资产时回退行为由单独的 fake devecocli 用例覆盖。

CLI smoke：

```bash
pnpm cli doctor --json
pnpm cli device list --json
pnpm cli device screenshot ./shots --json
pnpm cli ui layout --json > layout.json
pnpm cli ui find 'text=设置' --json
pnpm cli ui wait 50 --json
pnpm cli device info --json
pnpm cli device app list --filter settings --json
pnpm cli emulator list --json
pnpm cli auth status --json
pnpm cli docs search Navigation --json
pnpm cli docs read '<documentId>'
pnpm cli config path
```

## Mock 规则

- fake CLI/HDC 只替代外部进程，不替代核心逻辑；
- 设备相关测试没有真实设备时标记 skipped，不伪造设备连接；
- 截图测试可以用最小 PNG header 验证尺寸解析，但不能声称真实设备截图通过；
- 命令执行测试必须覆盖超时/取消后的进程组回收；路由测试必须覆盖 realpath、符号链接越界和兄弟目录前缀；
- 插件测试必须覆盖会话 `cwd` 注入、截图输出目录限制和 DSH 工具参数映射；
- 文档测试必须用临时 FTS5 数据库和 ZIP，验证 search/read/catalog、缓存提取和路径穿越；
- 直接工具链测试必须覆盖 hvigor 参数、HDC 安装/启动、未授权/无设备状态；
- DSH client 右侧设备面板的最终验证必须在真实 DSH UI 中完成，因为 slot、右侧栏、附件和 host 路由属于运行时契约。

## DSH 手动验收清单

1. DSH Plugins 页面显示 `@dsh-harmony/dsh-plugin` 且启用；
2. 打开已有会话或新建会话；
3. 会话头出现“设备”按钮，Composer 上方不再有设备条；
4. 点击“设备”后右侧栏打开“HarmonyOS 设备”tab，再次点击会聚焦现有 tab；
5. 面板内设备下拉有设备，刷新可用；
6. 点击右上角“刷新”，面板显示最新画面、更新时间、尺寸和来源；
7. 再点击一次刷新，确认预览更新且 `screenshots/previews/` 中该设备仍只有一个 `*.latest.*` 文件；
8. 点击“保存”，在系统保存面板确认后出现带时间戳的图片；
9. 点击“复制”，可把当前画面粘贴到支持图片剪贴板的应用；成功提示以浮层出现并在约 3 秒内消失；
10. 点击“附加”，Composer 出现 `harmony-*` 截图附件；提示消失后预览区高度不应变化；
11. 接入电源后打开“充电时保持亮屏”，确认状态显示已生效；
12. 关闭开关或拔掉电源，确认设备恢复原熄屏时间；
13. 点击“移除图片”能删除附件；
14. 发送消息后附件随消息提交。

## 真机验收

前置：

- 安装 DevEco Studio / HarmonyOS SDK（或 Command Line Tools）；
- HDC 可用（项目会自动扫描 `~/Library/OpenHarmony/Sdk/<版本>/toolchains/hdc`，也可以 `pnpm cli config set hdc <path>`）；
- `devecocli` 可选；只有 `auth login`、`signature generate`、`emulator`、`verify`、`apply/hotreload` 需要；status/list/stop 已有薄封装；
- 设备已授权。

最小检查：

```bash
pnpm cli doctor --json
pnpm cli device list --json
pnpm cli device screenshot .dsh-test/screenshots --json
pnpm cli ui layout --json > .dsh-test/layout.json
pnpm cli log --level E --tail 20
pnpm cli docs search Navigation --limit 3 --json
```

工程构建：

```bash
node /opt/homebrew/lib/node_modules/@deveco/deveco-code/node_modules/@deveco/deveco-cli/cli.js create \
  --app-name DshHarmonySmoke --project-path .dsh-test/DshHarmonySmoke --api-level 23
pnpm cli check arkts --project .dsh-test/DshHarmonySmoke
pnpm cli build .dsh-test/DshHarmonySmoke
```

直接 build 使用 DevEco Studio/CLT 的 hvigor/ohpm；真机 `run` 需要签名，未登录华为账号/未配置 `signingConfigs` 时，预期失败要如实记录，不要绕过。`run --apply` / `--hotreload` 仍需要 devecocli。

## 证据

验收产物放在 `.dsh-test/`（gitignore）：

- 截图和 `layout.json`；
- 隔离工程和 `entry-default-unsigned.hap`；
- 插件操作日志在 DSH 的 `plugin-operations` 目录。

文档记录更新到 `docs/real-device-test.md`。
