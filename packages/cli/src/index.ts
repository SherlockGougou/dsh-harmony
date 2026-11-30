#!/usr/bin/env node
import { Command } from "commander"
import { basename, join, resolve } from "node:path"
import { existsSync, statSync } from "node:fs"
import {
  appInfo,
  buildDirect,
  captureScreenshotPreferHdc,
  checkCompatDirect,
  checkArktsDirect,
  checkLintDirect,
  createProject,
  DevecoCli,
  HarmonyError,
  defaultScreenshotPath,
  deviceDetails,
  detectProject,
  devecoDoctor,
  hdcLog,
  hdcUiLayout,
  harmonyConfigPath,
  isExecutableFile,
  installApp,
  listApps,
  foregroundApp,
  listHarmonyDocCatalogs,
  listDevicesPreferHdc,
  readHarmonyConfig,
  readHarmonyDoc,
  runDirect,
  searchHarmonyDocs,
  startApp,
  stopApp,
  toHarmonyError,
  tryDetectProject,
  clearAppCache,
  clearAppData,
  uninstallApp,
  uiClick,
  uiDirFling,
  uiDoubleClick,
  uiDrag,
  uiFind,
  uiFling,
  uiLongClick,
  uiPressKey,
  uiSwipe,
  uiText,
  uiWait,
  writeHarmonyConfig,
  type HarmonyConfig,
  type ScreenshotResult,
} from "@dsh-harmony/core"

const program = new Command()

program
  .name("dsh-harmony")
  .description("HarmonyOS capability CLI for DeepSeek Harness")
  .version("0.1.0")

function print(value: unknown, json = false): void {
  if (json || typeof value === "string") {
    console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2))
    return
  }
  console.log(JSON.stringify(value, null, 2))
}

function fail(error: unknown): never {
  const harmony = toHarmonyError(error, "COMMAND_FAILED", "命令失败")
  console.error(JSON.stringify({ code: harmony.code, message: harmony.message }, null, 2))
  process.exit(1)
}

function projectPath(value?: string): string {
  return value ? detectProject(value).root : detectProject(process.cwd()).root
}

async function screenshot(input: { device?: string; output: string }): Promise<ScreenshotResult> {
  return await captureScreenshotPreferHdc(input)
}

program
  .command("doctor")
  .description("检查 Node、devecocli、DevEco Studio、HDC 和当前工程")
  .option("--project <path>", "要检测的工程目录")
  .option("--json", "输出 JSON")
  .action(async (options: { project?: string; json?: boolean }) => {
    const report = await devecoDoctor({ project: options.project })
    if (options.json) {
      print(report, true)
      return
    }
    console.log(`node: ${report.node}`)
    console.log(`devecocli: ${report.cli ? `${report.cli.version} (${report.cli.path})` : "未找到（可选后端）"}`)
    console.log(`DevEco Studio: ${report.studio ?? "未配置 DEVECO_HOME / DEVECO_CLI_STUDIO_PATH"}`)
    if (report.toolchain) {
      console.log(`toolchain: node=${report.toolchain.node ?? "?"} hvigor=${report.toolchain.hvigor ?? "?"}`)
      console.log(`           ohpm=${report.toolchain.ohpm ?? "?"} sdk=${report.toolchain.sdk ?? "?"}`)
    } else {
      console.log("toolchain: 未找到可用的 DevEco Studio / Command Line Tools")
    }
    console.log(
      `HDC: ${report.hdc.state}${report.hdc.executable ? ` ${report.hdc.executable.version ?? "unknown"} (${report.hdc.executable.path})` : ""}`,
    )
    console.log(
      `docs: ${report.docs.available ? `${report.docs.docsVersion ?? report.docs.version} ${report.docs.documents} 篇 (${report.docs.root})` : `不可用：${report.docs.error}`}`,
    )
    console.log(`config: ${report.config.path}${report.config.exists ? "" : "（尚未创建）"}`)
    console.log(`project: ${report.project ? `${report.project.root} (${report.project.bundleName ?? "no bundleName"})` : "当前目录不是 HarmonyOS 工程"}`)
    if (report.warnings.length) {
      console.log("warnings:")
      for (const warning of report.warnings) console.log(`  - ${warning}`)
    }
    if (report.errors.length) {
      console.log("errors:")
      for (const error of report.errors) console.log(`  - ${error}`)
    }
  })

program
  .command("project")
  .argument("[path]", "工程目录")
  .description("识别 HarmonyOS 工程并提取 bundleName/products/modules")
  .option("--json", "输出 JSON")
  .action((path: string | undefined, options: { json?: boolean }) => {
    const project = detectProject(path ?? process.cwd())
    if (options.json) {
      print(project, true)
      return
    }
    console.log(`root: ${project.root}`)
    console.log(`bundleName: ${project.bundleName ?? "unknown"}`)
    console.log(`products: ${project.products.join(", ") || "none"}`)
    console.log(`modules: ${project.modules.join(", ") || "none"}`)
    if (project.warnings.length) {
      console.log("warnings:")
      for (const warning of project.warnings) console.log(`  - ${warning}`)
    }
  })

const device = program.command("device").description("管理 HarmonyOS 设备")

device
  .command("list")
  .description("列出已连接设备和模拟器")
  .option("--json", "输出 JSON")
  .action(async (options: { json?: boolean }) => {
    const devices = await listDevicesPreferHdc()
    if (options.json) {
      print(devices, true)
      return
    }
    if (!devices.length) {
      console.log("没有已连接的设备")
      return
    }
    for (const item of devices) {
      console.log(`${item.serial}\t${item.status}\t${item.name ?? item.model ?? ""}\t${item.deviceType ?? item.kind ?? ""}`)
    }
  })

device
  .command("screenshot")
  .argument("<out>", "输出文件或目录")
  .description("抓取设备截图")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (out: string, options: { device?: string; json?: boolean }) => {
    const output =
      out.endsWith(".png") || out.endsWith(".jpeg") || out.endsWith(".jpg")
        ? out
        : join(out, basename(defaultScreenshotPath(options.device)))
    const shot = await screenshot({ device: options.device, output })
    if (options.json) {
      print(shot, true)
      return
    }
    console.log(`${shot.path} (${shot.width ?? "?"}x${shot.height ?? "?"}, ${shot.bytes} bytes, ${shot.source})`)
  })

device
  .command("info")
  .description("读取设备型号、系统版本和 API 版本")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { device?: string; json?: boolean }) => {
    const details = await deviceDetails({ device: options.device })
    if (options.json) {
      print(details, true)
      return
    }
    console.log(`${details.serial}\t${details.status}\t${details.productName ?? details.name ?? ""}`)
    console.log(`model: ${details.model ?? "?"}`)
    console.log(`brand: ${details.brand ?? "?"}`)
    console.log(`type: ${details.deviceType ?? "?"}`)
    console.log(`api: ${details.apiVersion ?? "?"}`)
    console.log(`os: ${details.osVersion ?? details.softwareVersion ?? "?"}`)
  })

const deviceApp = device.command("app").description("管理设备上的应用")

deviceApp
  .command("list")
  .description("列出已安装应用")
  .option("--device <serial>", "设备序列号或名称")
  .option("--filter <text>", "按 bundleName 或名称过滤")
  .option("--limit <n>", "最多返回数量", "200")
  .option("--json", "输出 JSON")
  .action(async (options: { device?: string; filter?: string; limit?: string; json?: boolean }) => {
    const result = await listApps({
      device: options.device,
      filter: options.filter,
      limit: options.limit ? Number(options.limit) : undefined,
    })
    if (options.json) {
      print(result, true)
      return
    }
    for (const app of result.apps) console.log(`${app.bundleName}\t${app.label ?? ""}`)
    console.log(`total: ${result.total}`)
  })

deviceApp
  .command("info")
  .argument("<bundleName>", "应用 bundleName")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (bundleName: string, options: { device?: string; json?: boolean }) => {
    const result = await appInfo({ device: options.device, bundleName })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(`${result.bundleName}\t${result.label ?? ""}`)
    console.log(`version: ${result.versionName ?? "?"} (${result.versionCode ?? "?"})`)
    console.log(`api: ${result.apiVersion ?? "?"}`)
    console.log(`mainAbility: ${result.mainAbility ?? "?"}`)
    console.log(`modules: ${result.modules.join(", ") || "none"}`)
  })

deviceApp
  .command("foreground")
  .description("读取当前前台应用")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { device?: string; json?: boolean }) => {
    const result = await foregroundApp({ device: options.device })
    if (options.json) {
      print(result ?? null, true)
      return
    }
    console.log(result ? `${result.bundleName}\t${result.abilityName ?? ""}\t${result.state ?? ""}` : "没有前台应用")
  })

deviceApp
  .command("start")
  .description("启动应用")
  .requiredOption("--bundle <name>", "应用 bundleName")
  .option("--ability <name>", "Ability 名称")
  .option("--action <name>", "Action")
  .option("--uri <uri>", "启动 URI")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(
    async (options: { bundle: string; ability?: string; action?: string; uri?: string; device?: string; json?: boolean }) => {
      const result = await startApp({
        bundleName: options.bundle,
        ability: options.ability,
        action: options.action,
        uri: options.uri,
        device: options.device,
      })
      if (options.json) {
        print(result, true)
        return
      }
      console.log(result.output.trim() || `已启动 ${result.bundleName}`)
    },
  )

deviceApp
  .command("stop")
  .description("强制停止应用")
  .requiredOption("--bundle <name>", "应用 bundleName")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { bundle: string; device?: string; json?: boolean }) => {
    const result = await stopApp({ bundleName: options.bundle, device: options.device })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已停止 ${result.bundleName}`)
  })

deviceApp
  .command("install")
  .argument("<files...>", "本地 .hap/.hsp 文件")
  .option("--project <path>", "把安装包限制在工程目录内")
  .option("--replace", "覆盖安装")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (files: string[], options: { project?: string; replace?: boolean; device?: string; json?: boolean }) => {
    const project = options.project ? detectProject(options.project).root : undefined
    const result = await installApp({
      files,
      project,
      replace: options.replace,
      device: options.device,
    })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已安装 ${files.join(", ")}`)
  })

deviceApp
  .command("uninstall")
  .description("卸载应用")
  .requiredOption("--bundle <name>", "应用 bundleName")
  .option("--confirm", "确认卸载")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { bundle: string; confirm?: boolean; device?: string; json?: boolean }) => {
    const result = await uninstallApp({
      bundleName: options.bundle,
      confirm: options.confirm,
      device: options.device,
    })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已卸载 ${result.bundleName}`)
  })

deviceApp
  .command("clearcache")
  .description("清除应用缓存")
  .requiredOption("--bundle <name>", "应用 bundleName")
  .option("--confirm", "确认清除")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { bundle: string; confirm?: boolean; device?: string; json?: boolean }) => {
    const result = await clearAppCache({
      bundleName: options.bundle,
      confirm: options.confirm,
      device: options.device,
    })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已清除 ${result.bundleName} 缓存`)
  })

deviceApp
  .command("cleardata")
  .description("清除应用数据")
  .requiredOption("--bundle <name>", "应用 bundleName")
  .option("--confirm", "确认清除")
  .option("--device <serial>", "设备序列号或名称")
  .option("--json", "输出 JSON")
  .action(async (options: { bundle: string; confirm?: boolean; device?: string; json?: boolean }) => {
    const result = await clearAppData({
      bundleName: options.bundle,
      confirm: options.confirm,
      device: options.device,
    })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已清除 ${result.bundleName} 数据`)
  })

const emulator = program.command("emulator").description("管理 HarmonyOS 模拟器（需要 devecocli）")

emulator
  .command("list")
  .description("列出模拟器实例")
  .option("--json", "输出 JSON")
  .action(async (options: { json?: boolean }) => {
    const result = await new DevecoCli().emulatorList()
    print(result, options.json)
  })

emulator
  .command("start")
  .argument("<names...>", "模拟器实例名称")
  .option("--hdc-port <port>", "HDC 端口 10000..16555")
  .option("--boot-mode <mode>", "coldboot/snapshot/reset")
  .option("--no-window", "无窗口启动")
  .option("--json", "输出 JSON")
  .action(async (names: string[], options: { hdcPort?: string; bootMode?: string; noWindow?: boolean; json?: boolean }) => {
    if (options.bootMode && !["coldboot", "snapshot", "reset"].includes(options.bootMode)) {
      throw new HarmonyError("INVALID_ARGUMENT", "boot-mode 必须是 coldboot、snapshot 或 reset")
    }
    const result = await new DevecoCli().emulatorStart({
      names,
      hdcPort: options.hdcPort ? Number(options.hdcPort) : undefined,
      bootMode: options.bootMode as "coldboot" | "snapshot" | "reset" | undefined,
      noWindow: options.noWindow,
    })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已启动 ${names.join(", ")}`)
  })

emulator
  .command("stop")
  .argument("<names...>", "模拟器实例名称或 serial")
  .option("--json", "输出 JSON")
  .action(async (names: string[], options: { json?: boolean }) => {
    const result = await new DevecoCli().emulatorStop({ names })
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || `已停止 ${names.join(", ")}`)
  })

const auth = program.command("auth").description("查看华为开发者账号状态（需要 devecocli）")

auth
  .command("status")
  .description("查看登录状态")
  .option("--json", "输出 JSON")
  .action(async (options: { json?: boolean }) => {
    const result = await new DevecoCli().authStatus()
    print(result, options.json)
  })

const signature = program.command("signature").description("生成应用签名（需要 devecocli 和已登录账号）")

signature
  .command("generate")
  .description("生成 debug/release 签名材料并写入 build-profile.json5")
  .option("--project <path>", "工程目录")
  .option("--force", "覆盖现有签名材料")
  .option("--team-id <id>", "团队 ID")
  .option("--product <name>", "product 名称")
  .option("--type <type>", "debug 或 release", "debug")
  .option("--confirm", "确认写入签名材料和工程配置")
  .option("--json", "输出 JSON")
  .action(
    async (options: {
      project?: string
      force?: boolean
      teamId?: string
      product?: string
      type?: string
      confirm?: boolean
      json?: boolean
    }) => {
      if (!options.confirm) {
        throw new HarmonyError("INVALID_ARGUMENT", "signature generate 需要 --confirm")
      }
      if (options.type !== "debug" && options.type !== "release") {
        throw new HarmonyError("INVALID_ARGUMENT", "type 必须是 debug 或 release")
      }
      const result = await new DevecoCli().signatureGenerate({
        project: projectPath(options.project),
        force: options.force,
        teamId: options.teamId,
        product: options.product,
        type: options.type,
      })
      if (options.json) {
        print(result, true)
        return
      }
      console.log(result.output.trim() || "签名完成")
    },
  )

program
  .command("create")
  .argument("[path]", "工程目录")
  .description("从内置模板创建 HarmonyOS 工程")
  .option("--app-name <name>", "应用名称")
  .option("--bundle-name <name>", "bundleName")
  .option("--sdk-version <version>", "target/compatible SDK 版本，例如 6.1.0(23)")
  .option("--device-types <types...>", "设备类型 phone/tablet/2in1/car/wearable/tv")
  .option("--json", "输出 JSON")
  .action(
    async (
      path: string | undefined,
      options: {
        appName?: string
        bundleName?: string
        sdkVersion?: string
        deviceTypes?: string[]
        json?: boolean
      },
    ) => {
      if (!path && !options.appName) {
        throw new HarmonyError("INVALID_ARGUMENT", "create 需要 path 或 --app-name")
      }
      const result = createProject({
        projectPath: path ?? join(process.cwd(), options.appName as string),
        appName: options.appName,
        bundleName: options.bundleName,
        sdkVersion: options.sdkVersion,
        deviceTypes: options.deviceTypes,
      })
      if (options.json) {
        print(result, true)
        return
      }
      console.log(`${result.project} (${result.bundleName}, ${result.files} files)`)
    },
  )

program
  .command("build")
  .argument("[path]", "工程目录")
  .description("构建 HarmonyOS 工程")
  .option("--product <name>", "product 名称")
  .option("--module <modules...>", "要构建的模块")
  .option("--mode <mode>", "构建模式", "debug")
  .option("--signing-config <name>", "覆盖 product signingConfig（走 devecocli）")
  .option("--debug-line", "向 hvigor 传递 debugLine=true")
  .option("--clean", "清理构建产物")
  .option("--json", "输出 JSON")
  .action(async (path: string | undefined, options: { product?: string; module?: string[]; mode?: string; signingConfig?: string; debugLine?: boolean; clean?: boolean; json?: boolean }) => {
    const root = projectPath(path)
    let result: { project: string; output: string; provider?: string }
    try {
      result = await buildDirect({
        project: root,
        product: options.product,
        modules: options.module,
        buildMode: options.mode,
        signingConfig: options.signingConfig,
        debugLine: options.debugLine,
        clean: options.clean,
      })
    } catch (direct) {
      try {
        result = await new DevecoCli().build({
          project: root,
          product: options.product,
          modules: options.module,
          buildMode: options.mode,
          signingConfig: options.signingConfig,
          debugLine: options.debugLine,
          clean: options.clean,
        })
      } catch (fallback) {
        const first = direct instanceof Error ? direct.message : String(direct)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `构建失败。直接工具链: ${first}；devecocli: ${second}`)
      }
    }
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || "构建完成")
  })

program
  .command("run")
  .argument("[path]", "工程目录")
  .description("构建、安装并运行 HarmonyOS 应用")
  .option("--module <modules...>", "要运行的模块")
  .option("--device <serial>", "目标设备")
  .option("--product <name>", "product 名称")
  .option("--mode <mode>", "构建模式", "debug")
  .option("--ability <name>", "Ability 名称")
  .option("--uninstall", "先卸载已安装应用")
  .option("--skip-build", "跳过构建")
  .option("--apply <file>", "增量 quickfix 文件列表")
  .option("--hotreload [action]", "热重载动作；省略时启动，stop 停止")
  .option("--hotreload-apply <file>", "热重载增量文件列表")
  .option("--debug-line", "向 hvigor 传递 debugLine=true")
  .option("--json", "输出 JSON")
  .action(async (path: string | undefined, options: Record<string, string | string[] | boolean | undefined>) => {
    const root = projectPath(path)
    const module = Array.isArray(options.module) ? options.module[0] : (options.module as string | undefined)
    const apply = options.apply as string | undefined
    const hotreload =
      options.hotreload === true
        ? "start"
        : (options.hotreload as string | undefined)
    let result: { project: string; output: string; provider?: string }
    try {
      result = await runDirect({
        project: root,
        module,
        device: options.device as string | undefined,
        product: options.product as string | undefined,
        buildMode: options.mode as string | undefined,
        ability: options.ability as string | undefined,
        uninstall: Boolean(options.uninstall),
        skipBuild: Boolean(options.skipBuild ?? options["skip-build"]),
        apply,
        hotreload,
        hotreloadApply: options["hotreload-apply"] as string | undefined,
        debugLine: Boolean(options["debug-line"]),
      })
    } catch (direct) {
      try {
        result = await new DevecoCli().runApp({
          project: root,
          module,
          device: options.device as string | undefined,
          product: options.product as string | undefined,
          buildMode: options.mode as string | undefined,
          ability: options.ability as string | undefined,
          uninstall: Boolean(options.uninstall),
          skipBuild: Boolean(options.skipBuild ?? options["skip-build"]),
          apply,
          hotreload,
          hotreloadApply: options["hotreload-apply"] as string | undefined,
          debugLine: Boolean(options["debug-line"]),
        })
      } catch (fallback) {
        const first = direct instanceof Error ? direct.message : String(direct)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `运行失败。直接工具链: ${first}；devecocli: ${second}`)
      }
    }
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output.trim() || "运行完成")
  })

program
  .command("log")
  .description("读取设备 hilog 或崩溃日志")
  .option("--device <serial>", "目标设备")
  .option("--crash", "只读取崩溃日志")
  .option("--level <level>", "日志级别 D/I/W/E/F")
  .option("--bundle <bundle>", "按 bundleName 过滤")
  .option("--keyword <keyword>", "关键词过滤")
  .option("--tail <n>", "只取最后 N 行")
  .option("--from <offset>", "开始偏移，例如 30s/5m")
  .option("--to <offset>", "结束偏移")
  .option("--json", "输出 JSON")
  .action(async (options: Record<string, string | boolean | undefined>) => {
    let result: { output: string }
    try {
      result = await hdcLog({
        device: options.device as string | undefined,
        crash: Boolean(options.crash),
        level: options.level as string | undefined,
        bundleName: options.bundle as string | undefined,
        keyword: options.keyword as string | undefined,
        tail: options.tail ? Number(options.tail) : undefined,
        from: options.from as string | undefined,
        to: options.to as string | undefined,
      })
    } catch (hdcError) {
      try {
        result = await new DevecoCli().log({
          device: options.device as string | undefined,
          crash: Boolean(options.crash),
          level: options.level as string | undefined,
          bundleName: options.bundle as string | undefined,
          keyword: options.keyword as string | undefined,
          tail: options.tail ? Number(options.tail) : undefined,
          from: options.from as string | undefined,
          to: options.to as string | undefined,
        })
      } catch (fallback) {
        const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `日志读取失败。HDC: ${first}；devecocli: ${second}`)
      }
    }
    if (options.json) {
      print(result, true)
      return
    }
    console.log(result.output)
  })

const docs = program.command("docs").description("搜索和读取本地 HarmonyOS 文档")

docs
  .command("search")
  .argument("<keywords...>", "关键词")
  .option("--catalog <name>", "限定文档目录")
  .option("--limit <n>", "返回数量")
  .option("--json", "输出 JSON")
  .action(async (keywords: string[], options: { catalog?: string; limit?: string; json?: boolean }) => {
    let result: unknown
    try {
      result = searchHarmonyDocs(keywords, {
        catalog: options.catalog,
        limit: options.limit ? Number(options.limit) : undefined,
      })
    } catch (offline) {
      try {
        result = await new DevecoCli().docsSearch(keywords, {
          catalog: options.catalog,
          limit: options.limit ? Number(options.limit) : undefined,
        })
      } catch (fallback) {
        const first = offline instanceof Error ? offline.message : String(offline)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `文档搜索失败。离线资产: ${first}；devecocli: ${second}`)
      }
    }
    print(result, options.json)
  })

docs
  .command("read")
  .argument("<documentId>", "文档 ID")
  .option("--json", "输出 JSON")
  .action(async (documentId: string, options: { json?: boolean }) => {
    let result: string
    try {
      result = readHarmonyDoc(documentId)
    } catch (offline) {
      try {
        result = await new DevecoCli().docsRead(documentId)
      } catch (fallback) {
        const first = offline instanceof Error ? offline.message : String(offline)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `读取文档失败。离线资产: ${first}；devecocli: ${second}`)
      }
    }
    print(options.json ? { documentId, content: result } : result, options.json)
  })

docs
  .command("catalog")
  .description("列出离线文档目录")
  .option("--json", "输出 JSON")
  .action(async (options: { json?: boolean }) => {
    let result: unknown
    try {
      result = listHarmonyDocCatalogs()
    } catch (offline) {
      try {
        result = await new DevecoCli().docsCatalog()
      } catch (fallback) {
        const first = offline instanceof Error ? offline.message : String(offline)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `读取文档目录失败。离线资产: ${first}；devecocli: ${second}`)
      }
    }
    print(result, options.json)
  })

const check = program.command("check").description("运行 DevEco 检查")

check
  .command("arkts")
  .argument("[files...]", "要检查的 .ets 文件")
  .option("--project <path>", "工程目录")
  .option("--fix", "自动修复高置信度问题")
  .option("--json", "输出 JSON")
  .action(async (files: string[], options: { project?: string; fix?: boolean; json?: boolean }) => {
    let result: { output: string; provider?: string; command?: string }
    try {
      result = await checkArktsDirect({
        files,
        project: options.project,
        fix: options.fix,
      })
    } catch (direct) {
      try {
        result = await new DevecoCli().checkArkts({
          files,
          project: options.project,
          fix: options.fix,
        })
      } catch (fallback) {
        const first = direct instanceof Error ? direct.message : String(direct)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `ArkTS 检查失败。直接工具链: ${first}；devecocli: ${second}`)
      }
    }
    print(options.json ? result : result.output, options.json)
  })

check
  .command("lint")
  .argument("[paths...]", "要检查的文件或目录")
  .option("--project <path>", "工程目录")
  .option("--fix", "自动修复可修复问题")
  .option("--incremental", "只检查增量文件")
  .option("--config-path <path>", "CodeLinter 配置")
  .option("--product <name>", "product 名称", "default")
  .option("--format <format>", "default/json/xml/html", "default")
  .option("--output-path <path>", "报告输出路径")
  .option("--json", "输出 JSON")
  .action(
    async (
      paths: string[],
      options: {
        project?: string
        fix?: boolean
        incremental?: boolean
        configPath?: string
        product?: string
        format?: "default" | "json" | "xml" | "html"
        outputPath?: string
        json?: boolean
      },
    ) => {
      const project = options.project
        ? projectPath(options.project)
        : paths.length && tryDetectProject(paths[0])
          ? tryDetectProject(paths[0])!.root
          : projectPath()
      const absolutePaths = paths.map((path) => resolve(path))
      let result: { output: string; report?: unknown }
      try {
        result = await checkLintDirect({
          project,
          paths: absolutePaths,
          fix: options.fix,
          incremental: options.incremental,
          configPath: options.configPath,
          product: options.product,
          format: options.format,
          outputPath: options.outputPath,
        })
      } catch (direct) {
        try {
          result = await new DevecoCli({ cwd: project }).checkLint({
            path: absolutePaths.length === 1 ? absolutePaths[0] : undefined,
            fix: options.fix,
            incremental: options.incremental,
            configPath: options.configPath,
            product: options.product,
            format: options.format,
            outputPath: options.outputPath,
          })
        } catch (fallback) {
          const first = direct instanceof Error ? direct.message : String(direct)
          const second = fallback instanceof Error ? fallback.message : String(fallback)
          throw new HarmonyError("COMMAND_FAILED", `CodeLinter 检查失败。直接工具链: ${first}；devecocli: ${second}`)
        }
      }
      if (options.json && "report" in result && result.report !== undefined) {
        print(result.report, true)
        return
      }
      print(result, Boolean(options.json))
    },
  )

check
  .command("compat")
  .argument("[files...]", "要检查的文件")
  .option("--project <path>", "工程目录")
  .option("--start-version <version>", "起始 API 版本")
  .option("--end-version <version>", "目标 API 版本")
  .option("--modules <modules...>", "模块名")
  .option("--module-paths <paths...>", "模块目录")
  .option("--format <format>", "default/json", "default")
  .option("--output-path <path>", "报告输出路径")
  .option("--limit <n>", "最多展示结果数")
  .option("--json", "输出 JSON")
  .action(
    async (
      files: string[],
      options: {
        project?: string
        startVersion?: string
        endVersion?: string
        modules?: string[]
        modulePaths?: string[]
        format?: "default" | "json"
        outputPath?: string
        limit?: string
        json?: boolean
      },
    ) => {
      if (!options.startVersion || !options.endVersion) {
        throw new HarmonyError("INVALID_ARGUMENT", "check compat 需要 --start-version 和 --end-version")
      }
      const project = projectPath(options.project)
      let result: { output: string }
      try {
        result = await checkCompatDirect({
          project,
          startVersion: options.startVersion,
          endVersion: options.endVersion,
          modulePaths: options.modulePaths,
          outputPath: options.outputPath,
        })
      } catch (direct) {
        try {
          result = await new DevecoCli({ cwd: project }).checkCompat({
            files,
            modules: options.modules,
            sourceVersion: options.startVersion,
            targetVersion: options.endVersion,
            format: options.format,
            outputPath: options.outputPath,
            limit: options.limit ? Number(options.limit) : undefined,
          })
        } catch (fallback) {
          const first = direct instanceof Error ? direct.message : String(direct)
          const second = fallback instanceof Error ? fallback.message : String(fallback)
          throw new HarmonyError("COMMAND_FAILED", `API 兼容检查失败。直接工具链: ${first}；devecocli: ${second}`)
        }
      }
      print(options.json ? result : result.output, options.json)
    },
  )

const ui = program.command("ui").description("检查和操作设备 UI")

function printUiResult(result: { output?: string }, json: boolean): void {
  if (json) {
    print(result, true)
    return
  }
  console.log(result.output?.trim() || JSON.stringify(result, null, 2))
}

function uiCommandError(action: string, hdcError: unknown, fallback: unknown): HarmonyError {
  const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
  const second = fallback instanceof Error ? fallback.message : String(fallback)
  return new HarmonyError("COMMAND_FAILED", `${action}失败。HDC: ${first}；devecocli: ${second}`)
}

ui
  .command("layout")
  .description("导出设备 UI 布局")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (options: { device?: string; json?: boolean }) => {
    let result: unknown
    try {
      result = await hdcUiLayout({ device: options.device })
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiLayout({
          device: options.device,
          format: options.json ? "json" : "default",
        })
      } catch (fallback) {
        const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
        const second = fallback instanceof Error ? fallback.message : String(fallback)
        throw new HarmonyError("COMMAND_FAILED", `UI 布局读取失败。HDC: ${first}；devecocli: ${second}`)
      }
    }
    print(result, options.json)
  })

ui
  .command("find")
  .argument("<selector>", "Selector，例如 text=设置,type=Button")
  .description("按 selector 查找可见 UI 节点")
  .option("--all", "返回全部匹配")
  .option("--timeout <ms>", "轮询超时，默认 3000 ms")
  .option("--interval <ms>", "轮询间隔，默认 300 ms")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(
    async (
      selector: string,
      options: { all?: boolean; timeout?: string; interval?: string; window?: string; device?: string; json?: boolean },
    ) => {
      let result: unknown
      try {
        result = await uiFind({
          selector,
          all: options.all,
          timeoutMs: options.timeout ? Number(options.timeout) : undefined,
          intervalMs: options.interval ? Number(options.interval) : undefined,
          window: options.window,
          device: options.device,
        })
      } catch (hdcError) {
        try {
          result = await new DevecoCli().uiFind({
            selector,
            all: options.all,
            timeoutMs: options.timeout ? Number(options.timeout) : undefined,
            window: options.window,
            device: options.device,
          })
        } catch (fallback) {
          throw uiCommandError("UI 查询", hdcError, fallback)
        }
      }
      print(result, options.json)
    },
  )

ui
  .command("wait")
  .argument("[selector]", "可选 selector；省略时纯等待")
  .argument("[timeout]", "等待毫秒数")
  .description("等待节点出现/消失，或纯等待")
  .option("--timeout <ms>", "等待毫秒数，优先于位置参数")
  .option("--interval <ms>", "轮询间隔，默认 300 ms")
  .option("--disappear", "等待匹配节点消失")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(
    async (
      selector: string | undefined,
      timeout: string | undefined,
      options: { timeout?: string; interval?: string; disappear?: boolean; window?: string; device?: string; json?: boolean },
    ) => {
      const selectorIsDuration =
        selector !== undefined &&
        /^\d+$/.test(selector) &&
        timeout === undefined &&
        options.timeout === undefined
      const effectiveSelector = selectorIsDuration ? undefined : selector
      const timeoutMs = options.timeout
        ? Number(options.timeout)
        : timeout
          ? Number(timeout)
          : selectorIsDuration
            ? Number(selector)
            : undefined
      let result: unknown
      try {
        result = await uiWait({
          selector: effectiveSelector,
          timeoutMs,
          intervalMs: options.interval ? Number(options.interval) : undefined,
          disappear: options.disappear,
          window: options.window,
          device: options.device,
        })
      } catch (hdcError) {
        try {
          result = await new DevecoCli().uiWait({
            selector: effectiveSelector,
            timeoutMs,
            disappear: options.disappear,
            window: options.window,
            device: options.device,
          })
        } catch (fallback) {
          throw uiCommandError("UI 等待", hdcError, fallback)
        }
      }
      print(result, options.json)
    },
  )

ui
  .command("click")
  .argument("[x]", "x 坐标")
  .argument("[y]", "y 坐标")
  .description("按坐标、id 或 selector 点击")
  .option("--selector <expr>", "Selector DSL")
  .option("--id <id>", "节点 id")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x: string | undefined, y: string | undefined, options: { selector?: string; id?: string; window?: string; device?: string; json?: boolean }) => {
    const target = {
      device: options.device,
      selector: options.selector,
      id: options.id,
      window: options.window,
      x: x === undefined ? undefined : Number(x),
      y: y === undefined ? undefined : Number(y),
    }
    let result: { output: string }
    try {
      result = await uiClick(target)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiClick(target)
      } catch (fallback) {
        throw uiCommandError("UI 点击", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("text")
  .argument("<text>", "要输入的文本")
  .argument("[x]", "x 坐标")
  .argument("[y]", "y 坐标")
  .description("向焦点、坐标、id 或 selector 输入文本")
  .option("--selector <expr>", "Selector DSL")
  .option("--id <id>", "节点 id")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (text: string, x: string | undefined, y: string | undefined, options: { selector?: string; id?: string; window?: string; device?: string; json?: boolean }) => {
    const target = {
      device: options.device,
      selector: options.selector,
      id: options.id,
      window: options.window,
      text,
      x: x === undefined ? undefined : Number(x),
      y: y === undefined ? undefined : Number(y),
    }
    let result: { output: string }
    try {
      result = await uiText(target)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiText(target)
      } catch (fallback) {
        throw uiCommandError("UI 文本输入", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

function targetActionOptions(options: {
  selector?: string
  id?: string
  window?: string
  device?: string
}) {
  return {
    selector: options.selector,
    id: options.id,
    window: options.window,
    device: options.device,
  }
}

ui
  .command("doubleclick")
  .argument("[x]", "x 坐标")
  .argument("[y]", "y 坐标")
  .description("双击坐标或节点")
  .option("--selector <expr>", "Selector DSL")
  .option("--id <id>", "节点 id")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x: string | undefined, y: string | undefined, options: { selector?: string; id?: string; window?: string; device?: string; json?: boolean }) => {
    const target = {
      ...targetActionOptions(options),
      x: x === undefined ? undefined : Number(x),
      y: y === undefined ? undefined : Number(y),
    }
    let result: { output: string }
    try {
      result = await uiDoubleClick(target)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiDoubleClick(target)
      } catch (fallback) {
        throw uiCommandError("UI 双击", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("longclick")
  .argument("[x]", "x 坐标")
  .argument("[y]", "y 坐标")
  .description("长按坐标或节点")
  .option("--selector <expr>", "Selector DSL")
  .option("--id <id>", "节点 id")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--duration <ms>", "长按时长，默认 1000")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x: string | undefined, y: string | undefined, options: { selector?: string; id?: string; window?: string; duration?: string; device?: string; json?: boolean }) => {
    const target = {
      ...targetActionOptions(options),
      x: x === undefined ? undefined : Number(x),
      y: y === undefined ? undefined : Number(y),
      durationMs: options.duration ? Number(options.duration) : undefined,
    }
    let result: { output: string }
    try {
      result = await uiLongClick(target)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiLongClick(target)
      } catch (fallback) {
        throw uiCommandError("UI 长按", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("swipe")
  .argument("[x1]", "起点 x")
  .argument("[y1]", "起点 y")
  .argument("[x2]", "终点 x")
  .argument("[y2]", "终点 y")
  .description("从起点滑动到终点")
  .option("--start <expr>", "起点 selector")
  .option("--end <expr>", "终点 selector")
  .option("--speed <n>", "速度 200..40000")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x1: string | undefined, y1: string | undefined, x2: string | undefined, y2: string | undefined, options: { start?: string; end?: string; speed?: string; window?: string; device?: string; json?: boolean }) => {
    const input = {
      x1: x1 === undefined ? undefined : Number(x1),
      y1: y1 === undefined ? undefined : Number(y1),
      x2: x2 === undefined ? undefined : Number(x2),
      y2: y2 === undefined ? undefined : Number(y2),
      start: options.start,
      end: options.end,
      speed: options.speed ? Number(options.speed) : undefined,
      window: options.window,
      device: options.device,
    }
    let result: { output: string }
    try {
      result = await uiSwipe(input)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiSwipe(input)
      } catch (fallback) {
        throw uiCommandError("UI 滑动", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("drag")
  .argument("[x1]", "起点 x")
  .argument("[y1]", "起点 y")
  .argument("[x2]", "终点 x")
  .argument("[y2]", "终点 y")
  .description("从起点拖拽到终点")
  .option("--start <expr>", "起点 selector")
  .option("--end <expr>", "终点 selector")
  .option("--speed <n>", "速度 200..40000")
  .option("--window <id>", "目标窗口 hostWindowId")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x1: string | undefined, y1: string | undefined, x2: string | undefined, y2: string | undefined, options: { start?: string; end?: string; speed?: string; window?: string; device?: string; json?: boolean }) => {
    const input = {
      x1: x1 === undefined ? undefined : Number(x1),
      y1: y1 === undefined ? undefined : Number(y1),
      x2: x2 === undefined ? undefined : Number(x2),
      y2: y2 === undefined ? undefined : Number(y2),
      start: options.start,
      end: options.end,
      speed: options.speed ? Number(options.speed) : undefined,
      window: options.window,
      device: options.device,
    }
    let result: { output: string }
    try {
      result = await uiDrag(input)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiDrag(input)
      } catch (fallback) {
        throw uiCommandError("UI 拖拽", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("fling")
  .argument("[x1]", "起点 x")
  .argument("[y1]", "起点 y")
  .argument("[x2]", "终点 x")
  .argument("[y2]", "终点 y")
  .description("从起点惯性滑动到终点")
  .option("--speed <n>", "速度 200..40000")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (x1: string | undefined, y1: string | undefined, x2: string | undefined, y2: string | undefined, options: { speed?: string; device?: string; json?: boolean }) => {
    const input = {
      x1: x1 === undefined ? undefined : Number(x1),
      y1: y1 === undefined ? undefined : Number(y1),
      x2: x2 === undefined ? undefined : Number(x2),
      y2: y2 === undefined ? undefined : Number(y2),
      speed: options.speed ? Number(options.speed) : undefined,
      device: options.device,
    }
    let result: { output: string }
    try {
      result = await uiFling({ ...input, x1: input.x1 as number, y1: input.y1 as number, x2: input.x2 as number, y2: input.y2 as number })
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiFling({ ...input, x1: input.x1 as number, y1: input.y1 as number, x2: input.x2 as number, y2: input.y2 as number })
      } catch (fallback) {
        throw uiCommandError("UI 惯性滑动", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("dircfling")
  .argument("<direction>", "up/down/left/right")
  .description("按方向快速滑动")
  .option("--speed <n>", "速度 200..40000")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (direction: string, options: { speed?: string; device?: string; json?: boolean }) => {
    if (!["up", "down", "left", "right"].includes(direction)) {
      throw new HarmonyError("INVALID_ARGUMENT", "direction 必须是 up、down、left 或 right")
    }
    const input = {
      direction: direction as "up" | "down" | "left" | "right",
      speed: options.speed ? Number(options.speed) : undefined,
      device: options.device,
    }
    let result: { output: string }
    try {
      result = await uiDirFling(input)
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiDirFling(input)
      } catch (fallback) {
        throw uiCommandError("UI 方向滑动", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

ui
  .command("press-key")
  .argument("<keys...>", "1..3 个按键，例如 back enter")
  .description("输入系统/硬件按键")
  .option("--device <serial>", "目标设备")
  .option("--json", "输出 JSON")
  .action(async (keys: string[], options: { device?: string; json?: boolean }) => {
    let result: { output: string }
    try {
      result = await uiPressKey({ keys, device: options.device })
    } catch (hdcError) {
      try {
        result = await new DevecoCli().uiPressKey({ keys, device: options.device })
      } catch (fallback) {
        throw uiCommandError("UI 按键", hdcError, fallback)
      }
    }
    printUiResult(result, Boolean(options.json))
  })

const config = program.command("config").description("管理 dsh-harmony 本地配置")

config
  .command("path")
  .description("显示配置文件路径")
  .action(() => {
    console.log(harmonyConfigPath())
  })

config
  .command("get")
  .argument("[field]", "hdc | studio | sdk | devecocli")
  .option("--json", "输出 JSON")
  .action((field: string | undefined, options: { json?: boolean }) => {
    const result = readHarmonyConfig()
    if (field) {
      const key = configField(field)
      print({ field, value: result.config[key] ?? null }, options.json)
      return
    }
    print(result, options.json)
  })

config
  .command("set")
  .argument("<field>", "hdc | studio | sdk | devecocli")
  .argument("<value>", "路径")
  .description("设置 HDC/Studio/SDK/devecocli 路径")
  .action((field: string, value: string) => {
    const key = configField(field)
    if (key === "hdcPath" && !isExecutableFile(value)) {
      throw new HarmonyError("INVALID_ARGUMENT", `HDC 不是可执行文件：${value}`)
    }
    if ((key === "devecoHome" || key === "sdkPath") && (!existsSync(value) || !statSync(value).isDirectory())) {
      throw new HarmonyError("INVALID_ARGUMENT", `${field} 必须是目录：${value}`)
    }
    if (key === "devecoCliPath" && !existsSync(value)) {
      throw new HarmonyError("INVALID_ARGUMENT", `devecocli 路径不存在：${value}`)
    }
    const current = readHarmonyConfig().config
    const next: HarmonyConfig = { ...current, [key]: value }
    const path = writeHarmonyConfig(next)
    console.log(`已写入 ${path}`)
  })

config
  .command("unset")
  .argument("<field>", "hdc | studio | sdk | devecocli")
  .description("清除配置项")
  .action((field: string) => {
    const key = configField(field)
    const current = readHarmonyConfig().config
    const next: HarmonyConfig = { ...current }
    delete next[key]
    const path = writeHarmonyConfig(next)
    console.log(`已写入 ${path}`)
  })

program.parseAsync(process.argv).catch((error) => fail(error))

function configField(field: string): keyof HarmonyConfig {
  const mapping: Record<string, keyof HarmonyConfig> = {
    hdc: "hdcPath",
    hdcPath: "hdcPath",
    studio: "devecoHome",
    devecoHome: "devecoHome",
    sdk: "sdkPath",
    sdkPath: "sdkPath",
    devecocli: "devecoCliPath",
    devecoCliPath: "devecoCliPath",
  }
  const key = mapping[field]
  if (!key) {
    throw new HarmonyError("INVALID_ARGUMENT", `未知配置项：${field}。可用：hdc、studio、sdk、devecocli`)
  }
  return key
}
