# 路线图

## 阶段 1：能力层与插件 MVP

- [x] `harmony-core`：工程识别、HDC 探针、设备列表、截图、日志、本机文档、ArkTS 检查
- [x] 离线文档资产包和 FTS5 搜索/全文读取
- [x] HDC 优先的设备/截图/UI/日志路径
- [x] 直接 hvigor/ohpm build 与直接 `arkts-check.cjs`
- [x] 可选 devecocli 后端和本地配置
- [x] `dsh-harmony` CLI
- [x] DSH 插件工具注册
- [x] `harmony-device`、`harmony-arkts` Skill
- [x] 上游版本检查脚本
- [x] DSH `0.2.2-rc.5` 本地 Bundle 安装与 `--dump-config` 验证
- [x] 真实设备上的设备发现、截图、UI 布局、点击和日志 smoke test
- [x] 真实 HarmonyOS 工程的工程识别、ArkTS 检查和 build smoke test
- [x] UI selector find/wait、元素点击/输入、双击/长按/滑动/拖拽/方向滑动/按键
- [x] 设备详情、应用列表/信息、启动/停止/安装/卸载/缓存/数据
- [x] DevEco CodeLinter 与 API compat 直接调用，devecocli 回退
- [x] 模板工程创建
- [x] auth status、signature generate、emulator list/start/stop 薄封装
- [x] hot reload/apply 参数透传
- [ ] 真机 install/run（需要先配置 signingConfigs）
- [ ] `auth` / `signature` / `emulator` 之外的 devecocli 命令继续迁移
- [ ] `ui-verification-mcp` 接入

## 阶段 2：产品化

- [x] DSH client plugin：右侧栏设备面板、截图预览、附加到对话
- [x] 面板刷新取帧、保存/复制、单设备单帧缓存与 Object URL 释放
- [ ] 截图历史库、设备设置页
- [ ] `verify_ui` 工具与多模态模型配置
- [ ] DFX 日志分析 Skill 与报告
- [ ] 设计稿转 ArkTS Skill
- [ ] `harmony-mcp` 独立 MCP server

## 阶段 3：自有桌面端

- [ ] 品牌 Electron 壳或 DSH Desktop profile
- [ ] macOS/Windows 签名、安装器、自动更新
- [ ] 企业代理、离线安装、权限策略
