import { existsSync, readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import type { Context } from "@deepseek-ai/cordis"
import { defineTool } from "@deepseek-ai/dsh-tools"
import type {} from "@deepseek-ai/dsh-skill"
import type { JsonValue } from "@deepseek-ai/dsh-util-values"
import {
  appInfo,
  buildDirect,
  captureScreenshotPreferHdc,
  checkCompatDirect,
  checkArktsDirect,
  checkLintDirect,
  createProject,
  DevecoCli,
  deviceDetails,
  defaultScreenshotPath,
  detectProject,
  devecoDoctor,
  hdcLog,
  hdcUiLayout,
  clearAppCache,
  clearAppData,
  foregroundApp,
  installApp,
  isExecutableFile,
  listApps,
  listHarmonyDocCatalogs,
  listDevicesPreferHdc,
  readHarmonyDoc,
  readHarmonyConfig,
  resolveScreenshotOutput,
  runDirect,
  searchHarmonyDocs,
  startApp,
  stopApp,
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
  uninstallApp,
  writeHarmonyConfig,
  type HarmonyConfig,
  type ScreenshotResult,
} from "@dsh-harmony/core"
import { registerDeviceRoutes } from "./routes.js"

export const name = "dsh-harmony"
export const inject = ["tools", "skills"]

function asJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

function text(value: JsonValue): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2)
}

function output() {
  return {
    schema: { type: "json" as const },
    render: (_args: unknown, value: JsonValue) => [{ type: "text" as const, text: text(value) }],
  }
}

type ToolExecutionContext = {
  agent?: {
    session: {
      header: {
        cwd?: string
      }
    }
  }
}

function executionCwd(exec?: ToolExecutionContext): string {
  return exec?.agent?.session.header.cwd ?? process.cwd()
}

function projectPath(value: string | undefined, exec?: ToolExecutionContext): string {
  const cwd = executionCwd(exec)
  return detectProject(value ? resolve(cwd, value) : cwd).root
}

function configKey(field: string): keyof HarmonyConfig {
  const mapping: Record<string, keyof HarmonyConfig> = {
    hdc: "hdcPath",
    studio: "devecoHome",
    sdk: "sdkPath",
    devecocli: "devecoCliPath",
  }
  const key = mapping[field]
  if (!key) throw new Error(`未知配置项：${field}`)
  return key
}

async function capture(input: { device?: string; output: string }): Promise<ScreenshotResult> {
  return await captureScreenshotPreferHdc(input)
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
}

function registerSkills(ctx: Context): void {
  if (!ctx.skills) return
  const skills = [
    {
      name: "harmony-device",
      description:
        "Use dsh-harmony device and screenshot tools safely on a connected HarmonyOS device or emulator. Covers device selection, screenshots, UI inspection and HDC boundaries.",
      file: "../skills/harmony-device/SKILL.md",
    },
    {
      name: "harmony-arkts",
      description:
        "ArkTS/ArkUI coding constraints for HarmonyOS. Load before writing or modifying .ets files; covers state management, layout, navigation, null safety and API checks.",
      file: "../skills/harmony-arkts/SKILL.md",
    },
  ]

  for (const skill of skills) {
    const content = stripFrontmatter(readFileSync(new URL(skill.file, import.meta.url), "utf8"))
    ctx.skills.register({
      name: skill.name,
      description: skill.description,
      content,
      source: "bundled",
      provider: "dsh-harmony",
    })
  }
}

export function apply(ctx: Context): void {
  registerSkills(ctx)

  ctx.inject(["webServer"], (scope) => {
    scope.effect(() => registerDeviceRoutes(scope as never), "dsh-harmony: device routes")
  })

  ctx.tools.register(
    defineTool({
      name: "harmony_doctor",
      description:
        "Check the local HarmonyOS toolchain: Node, DevEco Studio/CLT, HDC, offline docs, optional devecocli and the current project. Use this before build/run when the environment is unknown.",
      parameters: {
        project: { type: "string", description: "Optional HarmonyOS project directory." },
      },
      output: output(),
      async execute(args, exec) {
        const cwd = executionCwd(exec)
        return asJson(
          await devecoDoctor({
            project: args.project ? resolve(cwd, args.project) : undefined,
            cwd,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_project",
      description:
        "Detect a HarmonyOS project and return its root, bundleName, products and modules. Use it before switching directories or building another project.",
      parameters: {
        path: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
      },
      output: output(),
      async execute(args, exec) {
        const cwd = executionCwd(exec)
        return asJson(detectProject(args.path ? resolve(cwd, args.path) : cwd))
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_create",
      description:
        "Create a new HarmonyOS application from the bundled public template. Refuses non-empty destinations and validates the bundle name.",
      parameters: {
        projectPath: {
          type: "string",
          required: true,
          description: "New project directory, relative to the session cwd.",
        },
        appName: { type: "string", description: "Application label, default derived from the directory." },
        bundleName: { type: "string", description: "Bundle name, default com.example.<name>." },
        sdkVersion: { type: "string", description: "Target/compatible SDK label, for example 6.1.0(23)." },
        deviceTypes: {
          type: "array",
          items: { type: "string" },
          description: "phone/tablet/2in1/car/wearable/tv; default phone.",
        },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        return asJson(
          createProject({
            projectPath: resolve(executionCwd(exec), args.projectPath),
            appName: args.appName,
            bundleName: args.bundleName,
            sdkVersion: args.sdkVersion,
            deviceTypes: args.deviceTypes,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_config",
      description:
        "Inspect or set local dsh-harmony paths for HDC, DevEco Studio, SDK or the optional devecocli backend. Only set a value when the user explicitly provides the path.",
      parameters: {
        action: { type: "string", enum: ["get", "set"], required: true, description: "Read or write configuration." },
        field: { type: "string", enum: ["hdc", "studio", "sdk", "devecocli"], description: "Field to set; required for set." },
        value: { type: "string", description: "Path to set; required for set." },
      },
      output: output(),
      timeoutMs: 10_000,
      async execute(args) {
        if (args.action === "get") {
          return asJson(readHarmonyConfig())
        }
        if (!args.field || !args.value) {
          throw new Error("set 操作需要 field 和 value")
        }
        const key = configKey(args.field)
        if (key === "hdcPath" && !isExecutableFile(args.value)) {
          throw new Error(`HDC 不是可执行文件：${args.value}`)
        }
        if ((key === "devecoHome" || key === "sdkPath") && (!existsSync(args.value) || !statSync(args.value).isDirectory())) {
          throw new Error(`${args.field} 必须是目录：${args.value}`)
        }
        if (key === "devecoCliPath" && !existsSync(args.value)) {
          throw new Error(`devecocli 路径不存在：${args.value}`)
        }
        const current = readHarmonyConfig().config
        writeHarmonyConfig({ ...current, [key]: args.value })
        return asJson(readHarmonyConfig())
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_auth_status",
      description: "Check the Huawei Developer account login status used by the optional devecocli backend.",
      parameters: {},
      output: output(),
      timeoutMs: 30_000,
      async execute(_args, exec) {
        return asJson(await new DevecoCli({ cwd: executionCwd(exec) }).authStatus({ signal: exec.signal }))
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_signature_generate",
      description:
        "Generate debug/release signing material and write the signing config into build-profile.json5. Requires confirm=true because it writes project configuration and credential material.",
      parameters: {
        project: { type: "string", description: "Project directory; defaults to the session cwd." },
        confirm: { type: "boolean", required: true, description: "Must be true to write signing material." },
        force: { type: "boolean", description: "Overwrite existing signing material." },
        teamId: { type: "string", description: "Huawei team ID." },
        product: { type: "string", description: "Product name." },
        type: { type: "string", enum: ["debug", "release"], description: "Signing type, default debug." },
      },
      output: output(),
      timeoutMs: 10 * 60_000,
      async execute(args, exec) {
        if (args.confirm !== true) throw new Error("signature generate 需要 confirm=true")
        const root = projectPath(args.project, exec)
        return asJson(
          await new DevecoCli({ cwd: root }).signatureGenerate({
            project: root,
            force: args.force,
            teamId: args.teamId,
            product: args.product,
            type: args.type,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_build",
      description:
        "Build a HarmonyOS project with the local DevEco hvigor/ohpm toolchain, falling back to devecocli. Supports product, modules, debug/release mode and clean.",
      parameters: {
        project: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
        product: { type: "string", description: "Product name from build-profile.json5." },
        modules: { type: "array", items: { type: "string" }, description: "Modules to build." },
        mode: { type: "string", description: "Build mode, usually debug or release." },
        signingConfig: { type: "string", description: "Override the product signing config; uses the devecocli backend." },
        debugLine: { type: "boolean", description: "Pass debugLine=true to hvigor." },
        clean: { type: "boolean", description: "Clean build outputs instead of building." },
      },
      output: output(),
      timeoutMs: 30 * 60_000,
      async execute(args, exec) {
        const root = projectPath(args.project, exec)
        try {
          return asJson(
            await buildDirect({
              project: root,
              product: args.product,
              modules: args.modules,
              buildMode: args.mode,
              signingConfig: args.signingConfig,
              debugLine: args.debugLine,
              clean: args.clean,
              signal: exec.signal,
              env: process.env,
            }),
          )
        } catch (direct) {
          try {
            return asJson(
              await new DevecoCli({ cwd: executionCwd(exec) }).build({
                project: root,
                product: args.product,
                modules: args.modules,
                buildMode: args.mode,
                signingConfig: args.signingConfig,
                debugLine: args.debugLine,
                clean: args.clean,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = direct instanceof Error ? direct.message : String(direct)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`构建失败。直接工具链: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_run",
      description:
        "Build with hvigor, then install and launch through HDC. Falls back to devecocli when needed; apply/hotreload require the devecocli backend.",
      parameters: {
        project: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
        module: { type: "string", description: "Entry module or module@target." },
        device: { type: "string", description: "Device name or serial; required when multiple devices are connected." },
        product: { type: "string", description: "Product name." },
        mode: { type: "string", description: "Build mode." },
        ability: { type: "string", description: "Ability name." },
        uninstall: { type: "boolean", description: "Uninstall the existing app first." },
        skipBuild: { type: "boolean", description: "Deploy existing artifacts." },
        apply: { type: "string", description: "Changed-file list under .hvigor for quickfix deployment." },
        hotreload: { type: "string", description: "Hot-reload action; omit value for start, use stop to stop." },
        hotreloadApply: { type: "string", description: "Changed-file list under .hvigor for hot-reload apply." },
        debugLine: { type: "boolean", description: "Pass debugLine=true to devecocli build/apply/hot-reload." },
      },
      output: output(),
      timeoutMs: 20 * 60_000,
      async execute(args, exec) {
        const root = projectPath(args.project, exec)
        try {
          return asJson(
            await runDirect({
              project: root,
              module: args.module,
              device: args.device,
              product: args.product,
              buildMode: args.mode,
              ability: args.ability,
              uninstall: args.uninstall,
              skipBuild: args.skipBuild,
              apply: args.apply,
              hotreload: args.hotreload,
              hotreloadApply: args.hotreloadApply,
              debugLine: args.debugLine,
              signal: exec.signal,
            }),
          )
        } catch (direct) {
          try {
            return asJson(
              await new DevecoCli({ cwd: executionCwd(exec) }).runApp({
                project: root,
                module: args.module,
                device: args.device,
                product: args.product,
                buildMode: args.mode,
                ability: args.ability,
                uninstall: args.uninstall,
                skipBuild: args.skipBuild,
                apply: args.apply,
                hotreload: args.hotreload,
                hotreloadApply: args.hotreloadApply,
                debugLine: args.debugLine,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = direct instanceof Error ? direct.message : String(direct)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`运行失败。直接工具链: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_device_list",
      description:
        "List connected HarmonyOS devices and running emulators through local HDC first, including Connected/Offline/Unauthorized status.",
      parameters: {},
      output: output(),
      timeoutMs: 60_000,
      async execute() {
        return asJson(await listDevicesPreferHdc())
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_device_info",
      description:
        "Return detailed information for a connected HarmonyOS device: model, brand, product, device type, API level and OS build.",
      parameters: {
        device: { type: "string", description: "Device name or serial; optional when exactly one device is connected." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        return asJson(await deviceDetails({ device: args.device, signal: exec.signal }))
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_emulator",
      description:
        "List, start or stop DevEco emulator instances through devecocli. Starting an emulator can be slow and requires an installed instance.",
      parameters: {
        action: { type: "string", required: true, enum: ["list", "start", "stop"], description: "Emulator operation." },
        names: { type: "array", items: { type: "string" }, description: "Instance names or serials for start/stop." },
        hdcPort: { type: "number", description: "HDC port 10000..16555 for start." },
        bootMode: { type: "string", enum: ["coldboot", "snapshot", "reset"], description: "Start boot mode." },
        noWindow: { type: "boolean", description: "Start without a window." },
      },
      output: output(),
      timeoutMs: 10 * 60_000,
      async execute(args, exec) {
        const cli = new DevecoCli({ cwd: executionCwd(exec) })
        if (args.action === "list") return asJson(await cli.emulatorList({ signal: exec.signal }))
        if (!args.names?.length) throw new Error(`${args.action} 需要 names`)
        if (args.action === "stop") {
          return asJson(await cli.emulatorStop({ names: args.names, signal: exec.signal }))
        }
        return asJson(
          await cli.emulatorStart({
            names: args.names,
            hdcPort: args.hdcPort,
            bootMode: args.bootMode,
            noWindow: args.noWindow,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_app_list",
      description: "List installed HarmonyOS applications, optionally filtered by bundle name or label.",
      parameters: {
        device: { type: "string", description: "Device name or serial." },
        filter: { type: "string", description: "Case-insensitive bundle name or label filter." },
        limit: { type: "number", description: "Maximum results, default 200." },
      },
      output: output(),
      timeoutMs: 90_000,
      async execute(args, exec) {
        return asJson(
          await listApps({
            device: args.device,
            filter: args.filter,
            limit: args.limit,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_app_info",
      description: "Read installed app metadata by bundle name, including version, API level, main ability and modules.",
      parameters: {
        bundleName: { type: "string", required: true, description: "Application bundle name." },
        device: { type: "string", description: "Device name or serial." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        return asJson(
          await appInfo({
            bundleName: args.bundleName,
            device: args.device,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_app_control",
      description:
        "Query or control apps on a HarmonyOS device: foreground, start, stop, install, uninstall, clear cache or clear data. Destructive actions require confirm=true.",
      parameters: {
        action: {
          type: "string",
          required: true,
          enum: ["foreground", "start", "stop", "install", "uninstall", "clearcache", "cleardata"],
          description: "App operation.",
        },
        device: { type: "string", description: "Device name or serial." },
        bundleName: { type: "string", description: "Application bundle name." },
        ability: { type: "string", description: "Ability name for start." },
        actionName: { type: "string", description: "Intent action for start." },
        uri: { type: "string", description: "URI for start." },
        project: { type: "string", description: "Project directory; required for install." },
        files: { type: "array", items: { type: "string" }, description: "Local .hap/.hsp files for install." },
        replace: { type: "boolean", description: "Replace an existing app on install." },
        confirm: { type: "boolean", description: "Required for uninstall, clearcache and cleardata." },
      },
      output: output(),
      timeoutMs: 3 * 60_000,
      async execute(args, exec) {
        if (args.action === "foreground") {
          return asJson(await foregroundApp({ device: args.device, signal: exec.signal }))
        }
        if (args.action === "install") {
          if (!args.project) throw new Error("install 需要 project")
          if (!args.files?.length) throw new Error("install 需要 files")
          const root = projectPath(args.project, exec)
          return asJson(
            await installApp({
              project: root,
              files: args.files.map((file) => resolve(root, file)),
              replace: args.replace,
              device: args.device,
              signal: exec.signal,
            }),
          )
        }
        if (!args.bundleName) throw new Error(`${args.action} 需要 bundleName`)
        if (args.action === "start") {
          return asJson(
            await startApp({
              bundleName: args.bundleName,
              ability: args.ability,
              action: args.actionName,
              uri: args.uri,
              device: args.device,
              signal: exec.signal,
            }),
          )
        }
        if (args.action === "stop") {
          return asJson(
            await stopApp({
              bundleName: args.bundleName,
              device: args.device,
              signal: exec.signal,
            }),
          )
        }
        if (args.action === "uninstall") {
          return asJson(
            await uninstallApp({
              bundleName: args.bundleName,
              confirm: args.confirm,
              device: args.device,
              signal: exec.signal,
            }),
          )
        }
        if (args.action === "clearcache") {
          return asJson(
            await clearAppCache({
              bundleName: args.bundleName,
              confirm: args.confirm,
              device: args.device,
              signal: exec.signal,
            }),
          )
        }
        return asJson(
          await clearAppData({
            bundleName: args.bundleName,
            confirm: args.confirm,
            device: args.device,
            signal: exec.signal,
          }),
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_screenshot",
      description:
        "Capture a screenshot from a HarmonyOS device or emulator through HDC first, falling back to devecocli. Returns the local path and image dimensions.",
      parameters: {
        device: { type: "string", description: "Device name or serial; optional when exactly one device is connected." },
        output: {
          type: "string",
          description:
            "Output PNG/JPEG name or path inside $DSH_HOME/plugin-data/dsh-harmony/screenshots; defaults to that directory.",
        },
      },
      output: output(),
      timeoutMs: 120_000,
      async execute(args) {
        const path = args.output ? resolveScreenshotOutput(args.output) : defaultScreenshotPath(args.device)
        return asJson(await capture({ device: args.device, output: path }))
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_log",
      description:
        "Read HarmonyOS hilog or crash logs through local HDC first, falling back to devecocli. Supports level, bundle name, keyword, tail and time offsets. Does not follow streams.",
      parameters: {
        device: { type: "string", description: "Device name or serial." },
        crash: { type: "boolean", description: "Read crash logs only." },
        level: { type: "string", description: "Log level D, I, W, E or F." },
        bundleName: { type: "string", description: "Filter by application bundle name." },
        keyword: { type: "string", description: "Keyword filter." },
        tail: { type: "number", description: "Return only the last N lines." },
        from: { type: "string", description: "Start offset from now, for example 30s or 5m." },
        to: { type: "string", description: "End offset from now." },
      },
      output: output(),
      timeoutMs: 90_000,
      async execute(args, exec) {
        try {
          return asJson(
            await hdcLog({
              device: args.device,
              crash: args.crash,
              level: args.level,
              bundleName: args.bundleName,
              keyword: args.keyword,
              tail: args.tail,
              from: args.from,
              to: args.to,
              signal: exec.signal,
            }),
          )
        } catch (hdcError) {
          try {
            return asJson(
              await new DevecoCli().log({
                device: args.device,
                crash: args.crash,
                level: args.level,
                bundleName: args.bundleName,
                keyword: args.keyword,
                tail: args.tail,
                from: args.from,
                to: args.to,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`日志读取失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_docs_search",
      description:
        "Search the offline HarmonyOS documentation bundled with dsh-harmony. If the assets are unavailable, fall back to devecocli. Use it for API signatures, ArkTS/ArkUI guides and platform behavior instead of guessing.",
      parameters: {
        keywords: { type: "array", items: { type: "string" }, required: true, description: "Search keywords." },
        catalog: { type: "string", description: "Optional catalog name." },
        limit: { type: "number", description: "Maximum number of results." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        try {
          return asJson(
            searchHarmonyDocs(args.keywords, {
              catalog: args.catalog,
              limit: args.limit,
            }),
          )
        } catch (offline) {
          try {
            return asJson(
              await new DevecoCli().docsSearch(args.keywords, {
                catalog: args.catalog,
                limit: args.limit,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = offline instanceof Error ? offline.message : String(offline)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`文档搜索失败。离线资产: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_docs_read",
      description:
        "Read the full Markdown content of a HarmonyOS document by its documentId from the offline documentation pack, falling back to devecocli.",
      parameters: {
        documentId: { type: "string", required: true, description: "Document ID returned by harmony_docs_search." },
      },
      output: output(),
      timeoutMs: 30_000,
      async execute(args, exec) {
        try {
          return readHarmonyDoc(args.documentId)
        } catch (offline) {
          try {
            return await new DevecoCli().docsRead(args.documentId, { signal: exec.signal })
          } catch (fallback) {
            const first = offline instanceof Error ? offline.message : String(offline)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`读取文档失败。离线资产: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_docs_catalog",
      description: "List the offline HarmonyOS documentation catalogs and their stable catalog names.",
      parameters: {},
      output: output(),
      timeoutMs: 10_000,
      async execute(_args, exec) {
        try {
          return asJson(listHarmonyDocCatalogs())
        } catch (offline) {
          try {
            return asJson(await new DevecoCli().docsCatalog({ signal: exec.signal }))
          } catch (fallback) {
            const first = offline instanceof Error ? offline.message : String(offline)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`读取文档目录失败。离线资产: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_check_arkts",
      description:
        "Run devecocli check arkts on .ets files. Use it after editing ArkTS and before a full build; it catches most syntax and API errors faster.",
      parameters: {
        files: { type: "array", items: { type: "string" }, description: "Specific .ets files; defaults to the whole project." },
        project: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
        fix: { type: "boolean", description: "Apply high-confidence automatic fixes." },
      },
      output: output(),
      timeoutMs: 10 * 60_000,
      async execute(args, exec) {
        const cwd = executionCwd(exec)
        try {
          return asJson(
            await checkArktsDirect({
              cwd,
              files: args.files,
              project: args.project ? resolve(cwd, args.project) : cwd,
              fix: args.fix,
              signal: exec.signal,
            }),
          )
        } catch (direct) {
          try {
            return asJson(
              await new DevecoCli({ cwd }).checkArkts({
                files: args.files,
                project: args.project ? resolve(cwd, args.project) : undefined,
                fix: args.fix,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = direct instanceof Error ? direct.message : String(direct)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`ArkTS 检查失败。直接工具链: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_check_lint",
      description:
        "Run DevEco Code Linter on a project, directory or files. Uses the installed Studio/CLT component first and falls back to devecocli.",
      parameters: {
        project: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
        paths: { type: "array", items: { type: "string" }, description: "Files or directories relative to the project." },
        fix: { type: "boolean", description: "Apply automatic fixes." },
        incremental: { type: "boolean", description: "Only lint changed files." },
        configPath: { type: "string", description: "CodeLinter .json/.json5 config path relative to the project." },
        product: { type: "string", description: "Product name; default default." },
        format: { type: "string", enum: ["default", "json", "xml", "html"], description: "Report format." },
        outputPath: { type: "string", description: "Report output path." },
      },
      output: output(),
      timeoutMs: 10 * 60_000,
      async execute(args, exec) {
        const root = projectPath(args.project, exec)
        try {
          return asJson(
            await checkLintDirect({
              project: root,
              paths: args.paths,
              fix: args.fix,
              incremental: args.incremental,
              configPath: args.configPath,
              product: args.product,
              format: args.format,
              outputPath: args.outputPath,
              signal: exec.signal,
            }),
          )
        } catch (direct) {
          try {
            return asJson(
              await new DevecoCli({ cwd: root }).checkLint({
                path: args.paths?.length === 1 ? args.paths[0] : undefined,
                fix: args.fix,
                incremental: args.incremental,
                configPath: args.configPath,
                product: args.product,
                format: args.format,
                outputPath: args.outputPath,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = direct instanceof Error ? direct.message : String(direct)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`CodeLinter 检查失败。直接工具链: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_check_compat",
      description:
        "Run HarmonyOS API compatibility checks between two SDK versions. Uses the installed DevEco apiscan component first and falls back to devecocli.",
      parameters: {
        project: { type: "string", description: "Project directory; defaults to the DSH session working directory." },
        files: { type: "array", items: { type: "string" }, description: "Specific files for the fallback CLI." },
        startVersion: { type: "string", required: true, description: "Starting API version label." },
        endVersion: { type: "string", required: true, description: "Target API version label." },
        modules: { type: "array", items: { type: "string" }, description: "Module names for the fallback CLI." },
        modulePaths: { type: "array", items: { type: "string" }, description: "Module directories for direct scanning." },
        outputPath: { type: "string", description: "CSV report output path." },
        limit: { type: "number", description: "Maximum findings in the fallback report." },
      },
      output: output(),
      timeoutMs: 10 * 60_000,
      async execute(args, exec) {
        const root = projectPath(args.project, exec)
        try {
          return asJson(
            await checkCompatDirect({
              project: root,
              startVersion: args.startVersion,
              endVersion: args.endVersion,
              modulePaths: args.modulePaths,
              outputPath: args.outputPath,
              signal: exec.signal,
            }),
          )
        } catch (direct) {
          try {
            return asJson(
              await new DevecoCli({ cwd: root }).checkCompat({
                files: args.files,
                modules: args.modules,
                sourceVersion: args.startVersion,
                targetVersion: args.endVersion,
                outputPath: args.outputPath,
                limit: args.limit,
                signal: exec.signal,
              }),
            )
          } catch (fallback) {
            const first = direct instanceof Error ? direct.message : String(direct)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`API 兼容检查失败。直接工具链: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_layout",
      description:
        "Dump the on-screen ArkUI layout tree through HDC first, falling back to devecocli. Use it to locate nodes before clicking or typing.",
      parameters: {
        device: { type: "string", description: "Device name or serial." },
        format: { type: "string", enum: ["default", "json"], description: "Output format; json is easier for automation." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        try {
          return asJson(await hdcUiLayout({ device: args.device, signal: exec.signal }))
        } catch (hdcError) {
          try {
            return asJson(
              await new DevecoCli().uiLayout({ device: args.device, format: args.format, signal: exec.signal }),
            )
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 布局读取失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_click",
      description:
        "Tap a coordinate or an on-screen element identified by selector or id. Uses HDC first and falls back to devecocli for complex selectors.",
      parameters: {
        x: { type: "number", description: "X coordinate; required with y in coordinate mode." },
        y: { type: "number", description: "Y coordinate; required with x in coordinate mode." },
        selector: { type: "string", description: "Selector such as text=Settings,type=Button." },
        id: { type: "string", description: "Node id or accessibility id." },
        window: { type: "string", description: "Target hostWindowId for selector/id mode." },
        device: { type: "string", description: "Device name or serial." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        const input = {
          device: args.device,
          x: args.x,
          y: args.y,
          selector: args.selector,
          id: args.id,
          window: args.window,
          signal: exec.signal,
        }
        try {
          return asJson(await uiClick(input))
        } catch (hdcError) {
          try {
            return asJson(
              await new DevecoCli().uiClick(input),
            )
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 点击失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_text",
      description:
        "Input text into the focused field, a coordinate, or an element selected by selector/id. Uses HDC first and falls back to devecocli.",
      parameters: {
        text: { type: "string", required: true, description: "Text to input." },
        device: { type: "string", description: "Device name or serial." },
        x: { type: "number", description: "Optional X coordinate." },
        y: { type: "number", description: "Optional Y coordinate." },
        selector: { type: "string", description: "Selector for the input element." },
        id: { type: "string", description: "Node id or accessibility id." },
        window: { type: "string", description: "Target hostWindowId for selector/id mode." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        const input = {
          device: args.device,
          text: args.text,
          x: args.x,
          y: args.y,
          selector: args.selector,
          id: args.id,
          window: args.window,
          signal: exec.signal,
        }
        try {
          return asJson(await uiText(input))
        } catch (hdcError) {
          try {
            return asJson(await new DevecoCli().uiText(input))
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 文本输入失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_find",
      description:
        "Find visible ArkUI nodes by selector. Supports text, key, description, id, type, boolean attributes and operators =, *=, ^=, $= and /=. Defaults to the focused window.",
      parameters: {
        selector: { type: "string", required: true, description: 'Selector such as text=Settings,type=Button or id="nav_main".' },
        all: { type: "boolean", description: "Return all matches instead of the first." },
        timeoutMs: { type: "number", description: "Polling timeout in milliseconds; default 3000." },
        intervalMs: { type: "number", description: "Polling interval in milliseconds; default 300." },
        window: { type: "string", description: "Target hostWindowId." },
        device: { type: "string", description: "Device name or serial." },
      },
      output: output(),
      timeoutMs: 90_000,
      async execute(args, exec) {
        const input = {
          selector: args.selector,
          all: args.all,
          timeoutMs: args.timeoutMs,
          intervalMs: args.intervalMs,
          window: args.window,
          device: args.device,
          signal: exec.signal,
        }
        try {
          return asJson(await uiFind(input))
        } catch (hdcError) {
          try {
            return asJson(await new DevecoCli().uiFind(input))
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 查询失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_wait",
      description:
        "Wait for a UI node to appear or disappear, or sleep when selector is omitted. Uses HDC layout polling first and falls back to devecocli.",
      parameters: {
        selector: { type: "string", description: "Selector to wait for; omit for a plain sleep." },
        timeoutMs: { type: "number", description: "Wait timeout in milliseconds; default 3000 for element wait." },
        intervalMs: { type: "number", description: "Polling interval in milliseconds; default 300." },
        disappear: { type: "boolean", description: "Wait until the selector disappears." },
        window: { type: "string", description: "Target hostWindowId." },
        device: { type: "string", description: "Device name or serial." },
      },
      output: output(),
      timeoutMs: 120_000,
      async execute(args, exec) {
        const input = {
          selector: args.selector,
          timeoutMs: args.timeoutMs,
          intervalMs: args.intervalMs,
          disappear: args.disappear,
          window: args.window,
          device: args.device,
          signal: exec.signal,
        }
        try {
          return asJson(await uiWait(input))
        } catch (hdcError) {
          try {
            return asJson(await new DevecoCli().uiWait(input))
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 等待失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_gesture",
      description:
        "Run a UI gesture: double-click, long-click, swipe, drag, fling or directional fling. Targets can be coordinates, selector or id where supported. Uses HDC first and falls back to devecocli.",
      parameters: {
        action: {
          type: "string",
          required: true,
          enum: ["doubleclick", "longclick", "swipe", "drag", "fling", "dircfling"],
          description: "Gesture action.",
        },
        device: { type: "string", description: "Device name or serial." },
        selector: { type: "string", description: "Target selector for click/gesture start or end." },
        id: { type: "string", description: "Node id or accessibility id." },
        window: { type: "string", description: "Target hostWindowId." },
        x: { type: "number", description: "Target or start X coordinate." },
        y: { type: "number", description: "Target or start Y coordinate." },
        x2: { type: "number", description: "End X coordinate for swipe/drag/fling." },
        y2: { type: "number", description: "End Y coordinate for swipe/drag/fling." },
        start: { type: "string", description: "Start selector for swipe/drag." },
        end: { type: "string", description: "End selector for swipe/drag." },
        direction: { type: "string", enum: ["up", "down", "left", "right"], description: "Direction for dircfling." },
        durationMs: { type: "number", description: "Long-click duration; direct HDC uses the system default." },
        speed: { type: "number", description: "Gesture speed 200..40000 px/s." },
      },
      output: output(),
      timeoutMs: 120_000,
      async execute(args, exec) {
        const base = {
          device: args.device,
          selector: args.selector,
          id: args.id,
          window: args.window,
          x: args.x,
          y: args.y,
          x1: args.x,
          y1: args.y,
          x2: args.x2,
          y2: args.y2,
          start: args.start,
          end: args.end,
          durationMs: args.durationMs,
          speed: args.speed,
          signal: exec.signal,
        }
        const action = args.action
        try {
          if (action === "doubleclick") return asJson(await uiDoubleClick(base))
          if (action === "longclick") return asJson(await uiLongClick(base))
          if (action === "swipe") return asJson(await uiSwipe(base))
          if (action === "drag") return asJson(await uiDrag(base))
          if (action === "fling") {
            if (args.x === undefined || args.y === undefined || args.x2 === undefined || args.y2 === undefined) {
              throw new Error("fling 需要 x、y、x2、y2")
            }
            return asJson(await uiFling({ ...base, x1: args.x, y1: args.y, x2: args.x2, y2: args.y2 }))
          }
          if (args.direction !== "up" && args.direction !== "down" && args.direction !== "left" && args.direction !== "right") {
            throw new Error("dircfling 需要 direction=up/down/left/right")
          }
          return asJson(await uiDirFling({
            device: args.device,
            direction: args.direction,
            speed: args.speed,
            signal: exec.signal,
          }))
        } catch (hdcError) {
          try {
            if (action === "doubleclick") return asJson(await new DevecoCli().uiDoubleClick(base))
            if (action === "longclick") return asJson(await new DevecoCli().uiLongClick(base))
            if (action === "swipe") return asJson(await new DevecoCli().uiSwipe(base))
            if (action === "drag") return asJson(await new DevecoCli().uiDrag(base))
            if (action === "fling") {
              if (args.x === undefined || args.y === undefined || args.x2 === undefined || args.y2 === undefined) {
                throw new Error("fling 需要 x、y、x2、y2")
              }
              return asJson(await new DevecoCli().uiFling({ ...base, x1: args.x, y1: args.y, x2: args.x2, y2: args.y2 }))
            }
            if (args.direction !== "up" && args.direction !== "down" && args.direction !== "left" && args.direction !== "right") {
              throw new Error("dircfling 需要 direction=up/down/left/right")
            }
            return asJson(await new DevecoCli().uiDirFling({
              device: args.device,
              direction: args.direction,
              signal: exec.signal,
            }))
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 手势失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: "harmony_ui_key",
      description: "Press one to three hardware or system keys through HDC uitest, falling back to devecocli.",
      parameters: {
        keys: {
          type: "array",
          items: { type: "string" },
          required: true,
          description: "1..3 keys, for example back, enter, or numeric key codes.",
        },
        device: { type: "string", description: "Device name or serial." },
      },
      output: output(),
      timeoutMs: 60_000,
      async execute(args, exec) {
        const input = { keys: args.keys, device: args.device, signal: exec.signal }
        try {
          return asJson(await uiPressKey(input))
        } catch (hdcError) {
          try {
            return asJson(await new DevecoCli().uiPressKey(input))
          } catch (fallback) {
            const first = hdcError instanceof Error ? hdcError.message : String(hdcError)
            const second = fallback instanceof Error ? fallback.message : String(fallback)
            throw new Error(`UI 按键失败。HDC: ${first}；devecocli: ${second}`)
          }
        }
      },
    }),
  )
}
