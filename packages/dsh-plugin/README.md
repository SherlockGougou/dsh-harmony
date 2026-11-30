# @dsh-harmony/dsh-plugin

DSH 的 HarmonyOS 工具与 Skill 插件。安装后注册：

- `harmony_doctor`
- `harmony_project`
- `harmony_create`
- `harmony_config`
- `harmony_auth_status`
- `harmony_signature_generate`
- `harmony_build`
- `harmony_run`
- `harmony_device_list`
- `harmony_device_info`
- `harmony_emulator`
- `harmony_app_list`
- `harmony_app_info`
- `harmony_app_control`
- `harmony_screenshot`
- `harmony_log`
- `harmony_docs_search`
- `harmony_docs_read`
- `harmony_docs_catalog`
- `harmony_check_arkts`
- `harmony_check_lint`
- `harmony_check_compat`
- `harmony_ui_layout`
- `harmony_ui_find`
- `harmony_ui_wait`
- `harmony_ui_gesture`
- `harmony_ui_key`
- `harmony_ui_click`
- `harmony_ui_text`
- `harmony-device` Skill
- `harmony-arkts` Skill
- 会话头“设备”入口和 DSH 右侧栏“HarmonyOS 设备”面板（选择设备、刷新取帧、保存/复制/附加、充电时保持亮屏）

## 安装

```bash
pnpm build
dsh plugin --profile desktop add ./packages/dsh-plugin
```

从 GitHub Release 安装预构建包（自带轻量 `@dsh-harmony/harmony-docs`，不要求 npm 发布）：

```bash
dsh plugin --profile desktop add \
  https://github.com/SherlockGougou/dsh-harmony/releases/latest/download/dsh-harmony.tgz
```

## 环境

离线文档随 `@dsh-harmony/harmony-docs` 安装；文档工具优先读取随包资产，缺失时回退
devecocli。上游 npm 包声明 MIT，本项目保留上游许可和来源版本。
插件按以下顺序查找文档资产：

1. `DSH_HARMONY_DOCS_ROOT`
2. `@dsh-harmony/harmony-docs`
3. `$DSH_HOME/plugin-data/dsh-harmony/docs/` 缓存

`DSH_HARMONY_DOCS_ROOT` 可指向自定义文档目录；没有可用资产时，文档工具回退
devecocli。

HDC 按以下顺序解析：

1. `HDC_PATH`
2. `$DSH_HOME/plugin-data/dsh-harmony/config.json` 的 `hdcPath`
3. PATH 中的 `hdc`
4. `DEVECO_SDK_HOME` / `OHOS_SDK_HOME` / `HOS_SDK_HOME`
5. 已安装的 HarmonyOS SDK 和 DevEco Studio/CLT

`devecocli` 是可选后端，按以下顺序解析：

1. `DEVECO_CLI_PATH`
2. `$DSH_HOME/plugin-data/dsh-harmony/config.json` 的 `devecoCliPath`
3. PATH 中的 `devecocli`
4. `@deveco/deveco-code` 内置的 `devecocli`
5. DevEco Code Offline 资源目录

构建优先直接使用 DevEco Studio/CLT 的 hvigor/ohpm；设备、截图、日志、应用生命周期和 UI 优先直接使用 HDC；CodeLinter/API compat 优先使用本地 Studio/CLT 组件。`auth`、`signature`、`emulator`、`apply/hotreload` 仍使用 devecocli。
