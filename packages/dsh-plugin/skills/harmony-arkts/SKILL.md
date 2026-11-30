---
name: harmony-arkts
description: "ArkTS/ArkUI coding constraints for HarmonyOS. Load before writing or modifying .ets files."
---

# ArkTS / ArkUI 编码约束

写 `.ets` 前先确认项目 API 版本和现有代码风格；需要 API 签名时先用 `harmony_docs_search` 找到 `documentId`，再用 `harmony_docs_read` 读取全文，不要凭记忆编造参数。`harmony_docs_catalog` 可以列出离线目录。

## 类型与语法

1. 不使用 `any`、`unknown` 和对象解构；回调参数、泛型调用和集合元素类型显式标注。
2. `Map`、`Array.find`、可选属性取值要做判空或提供默认值。
3. ArkTS 不支持声明合并；同一项目内顶层 `interface`/`class`/`struct` 名称不能重复，也不能与系统组件重名。
4. 变量、参数和方法名避开组件保留字，例如 `builder`、`create`、`value`。
5. `@State`、`@Prop`、`@Local` 成员名不要与链式布局属性重名，例如 `width`、`height`、`margin`、`padding`、`offset`、`position`。

## 组件与 build

1. `@Entry` 根节点必须是单个容器组件；`@Component` 根节点也必须唯一，`ForEach` 不能作为根节点。
2. `build()` 中不声明局部变量、不使用 `console`。
3. `ForEach`、`LazyForEach`、`Repeat` 必须显式提供稳定 key，优先业务 ID，不要用索引。
4. `Button('文本')` 与子组件二选一；`@Builder` 返回 `void`，调用处不能链式调用。
5. 嵌套 `ForEach` 使用不同的参数名。
6. `List` 只放 `ListItem`，`Grid` 只放 `GridItem`；`ForEach` 不是真实组件，不能直接加通用布局属性。

## 状态管理

1. V1 与 V2 不混用：`@Component` 使用 `@State/@Prop/@Link/@Provide/@Consume/@Watch/@ObjectLink`；`@ComponentV2` 使用 `@Local/@Param/@Provider/@Consumer/@Monitor/@Computed`。
2. `@State` 只代理第一层；嵌套对象变化需要 `@Observed` + `@ObjectLink` 或 V2 的 `@ObservedV2/@Trace`。
3. `@Param` 只读，不能在子组件内整体赋值；`@ObjectLink` 不能整体替换对象，只能改属性。
4. `AppStorageV2/PersistenceV2` 只在 `@ComponentV2` 内使用。

## 布局与导航

1. `Navigation`/`NavDestination` 的路由表和 `.navDestination` 不要重复声明。
2. `loadContent` 的路径必须与 `main_pages.json` 注册一致。
3. 不要通过 `AppStorage` 共享 `NavPathStack`。

## 提交前

编辑完成后先运行 `harmony_check_arkts`，再运行 `harmony_build`。两者优先使用 DevEco Studio/CLT 的直接工具链；失败信息会同时保留直接工具链和可选 devecocli 的上下文。静态检查失败时不要用跳过检查或改断言的方式绕过。
