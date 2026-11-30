import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { apply } from "../src/index.js"

type RegisteredTool = {
  name: string
  execute: (
    args: unknown,
    exec: {
      signal: AbortSignal
      agent?: { session: { header: { cwd?: string } } }
    },
  ) => Promise<unknown>
}

const dirs: string[] = []
const originalDshHome = process.env.DSH_HOME
const bundledDocsRoot = join(process.cwd(), "packages", "harmony-docs", "deveco", "1.3.12")

function fakeCli(): { dir: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-plugin-"))
  dirs.push(dir)
  const script = join(dir, "fake-devecocli.cjs")
  writeFileSync(
    script,
    `
const args = process.argv.slice(2);
const fs = require("node:fs");
if (process.env.CWD_FILE) fs.writeFileSync(process.env.CWD_FILE, process.cwd());
if (args[0] === "--version") {
  console.log("1.3.12");
} else if (args[0] === "device" && args[1] === "list") {
  console.log(JSON.stringify({ devices: [{ serial: "127.0.0.1:5555", name: "Emulator", status: "Connected" }] }));
} else if (args[0] === "docs" && args[1] === "search") {
  console.log(JSON.stringify([{ title: "Fallback doc", documentId: "fallback/doc", snippet: "fallback" }]));
} else if (args[0] === "docs" && args[1] === "catalog") {
  console.log(JSON.stringify([{ id: 0, name: "fallback", title: "Fallback" }]));
} else {
  console.log("ok");
}
`,
  )
  chmodSync(script, 0o755)
  return { dir, script }
}

function fakeHdc(): { dir: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), "{{SECRET_6dqcsx7n}}"))
  dirs.push(dir)
  const script = join(dir, "fake-hdc.cjs")
  writeFileSync(
    script,
    `
const args = process.argv.slice(2);
const fs = require("node:fs");
const path = require("node:path");
if (args[0] === "version") {
  console.log("Ver: 3.2.0f");
} else if (args[0] === "list" && args[1] === "targets") {
  console.log("127.0.0.1:5555\\t\\tUSB\\tConnected\\tEmulator");
} else if (args[0] === "-t" && args[2] === "file" && args[3] === "recv") {
  const local = args[5];
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, process.env.HDC_FAKE_LAYOUT || "{}");
} else {
  console.log("ok");
}
`,
  )
  chmodSync(script, 0o755)
  return { dir, script }
}

function fakeArktsAssets(): { root: string } {
  const root = mkdtempSync(join(tmpdir(), "{{SECRET_3bsa0lmx}}"))
  dirs.push(root)
  writeFileSync(
    join(root, "arkts-check.cjs"),
    `
const fs = require("node:fs");
if (process.env.CWD_FILE) fs.writeFileSync(process.env.CWD_FILE, process.cwd());
console.log("direct-check-ok");
`,
  )
  return { root }
}

function fakeStudio(): { app: string } {
  const root = mkdtempSync(join(tmpdir(), "{{SECRET_0bi42iqy}}"))
  dirs.push(root)
  const app = join(root, "DevEco-Studio-26.0.0.app")
  const contents = join(app, "Contents")
  mkdirSync(join(contents, "tools", "node", "bin"), { recursive: true })
  mkdirSync(join(contents, "sdk"), { recursive: true })
  symlinkSync(process.execPath, join(contents, "tools", "node", "bin", "node"))
  return { app }
}

function createTools(): Map<string, RegisteredTool> {
  const tools = new Map<string, RegisteredTool>()
  apply({
    tools: { register: (tool: RegisteredTool) => tools.set(tool.name, tool) },
    skills: { register: () => undefined },
    inject: () => () => {},
  } as never)
  return tools
}

function projectFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-project-"))
  dirs.push(dir)
  mkdirSync(join(dir, "AppScope"), { recursive: true })
  writeFileSync(join(dir, "AppScope", "app.json5"), `{ "app": { "bundleName": "com.example.demo" } }`)
  writeFileSync(
    join(dir, "build-profile.json5"),
    `{ "app": { "products": [{ "name": "default" }] }, "modules": [{ "name": "entry" }] }`,
  )
  writeFileSync(join(dir, "oh-package.json5"), `{ "name": "demo" }`)
  return dir
}

afterEach(() => {
  delete process.env.DEVECO_CLI_PATH
  delete process.env.CWD_FILE
  delete process.env.HDC_PATH
  delete process.env.HDC_FAKE_LAYOUT
  delete process.env.DSH_HARMONY_DOCS_ROOT
  delete process.env.DEVECO_CLI_STUDIO_PATH
  if (originalDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalDshHome
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("DSH Harmony plugin", () => {
  it("registers tools and bundled skills", () => {
    const tools = new Map<string, RegisteredTool>()
    const skills: Array<{ name: string; content: string }> = []
    apply({
      tools: { register: (tool: RegisteredTool) => tools.set(tool.name, tool) },
      skills: { register: (skill: { name: string; content: string }) => skills.push(skill) },
      inject: () => () => {},
    } as never)

    expect([...tools.keys()]).toEqual(
      expect.arrayContaining([
        "harmony_doctor",
        "harmony_project",
        "harmony_create",
        "harmony_config",
        "harmony_auth_status",
        "harmony_signature_generate",
        "harmony_build",
        "harmony_run",
        "harmony_device_list",
        "harmony_device_info",
        "harmony_emulator",
        "harmony_app_list",
        "harmony_app_info",
        "harmony_app_control",
        "harmony_screenshot",
        "harmony_log",
        "harmony_docs_search",
        "harmony_docs_read",
        "harmony_docs_catalog",
        "harmony_check_arkts",
        "harmony_check_lint",
        "harmony_check_compat",
        "harmony_ui_layout",
        "harmony_ui_click",
        "harmony_ui_text",
        "harmony_ui_find",
        "harmony_ui_wait",
        "harmony_ui_gesture",
        "harmony_ui_key",
      ]),
    )
    expect(tools.size).toBe(29)
    expect(skills.map((skill) => skill.name)).toEqual(["harmony-device", "harmony-arkts"])
    expect(skills[0]?.content).toContain("harmony_device_list")
    expect(skills[1]?.content).toContain("ArkTS")
  })

  it("registers offline docs tools and reads the bundled document pack", async () => {
    const home = mkdtempSync(join(tmpdir(), "{{SECRET_n1f5d2ra}}"))
    dirs.push(home)
    process.env.DSH_HOME = home
    process.env.DSH_HARMONY_DOCS_ROOT = bundledDocsRoot
    const tools = createTools()

    const catalogs = (await tools.get("harmony_docs_catalog")!.execute({}, { signal: new AbortController().signal })) as Array<{
      name: string
    }>
    expect(catalogs.map((item) => item.name)).toContain("harmonyos-references")

    const content = await tools.get("harmony_docs_read")!.execute(
      {
        documentId:
          "guides/harmonyos-guides/指南/应用框架/ArkUI_方舟UI框架/UI开发_ArkTS声明式开发范式/设置组件导航和页面路由/组件导航_Navigation_推荐/arkts-navigation-navigation",
      },
      { signal: new AbortController().signal },
    )
    expect(content).toContain("# 组件导航(Navigation) (推荐)")
  })

  it("falls back to devecocli when local docs archives are absent", async () => {
    const home = mkdtempSync(join(tmpdir(), "{{SECRET_n1f5d2ra}}"))
    const docsRoot = join(home, "docs")
    dirs.push(home)
    mkdirSync(docsRoot, { recursive: true })
    writeFileSync(
      join(docsRoot, "manifest.json"),
      JSON.stringify({
        devecoCliVersion: "1.3.12",
        docsZip: "docs.zip",
        indexZip: "index.zip",
        docsZipSha256: "",
        indexZipSha256: "",
        searchDbSha256: "",
        documents: 0,
        segments: 0,
        catalogs: [],
      }),
    )
    const { script } = fakeCli()
    process.env.DSH_HOME = home
    process.env.DSH_HARMONY_DOCS_ROOT = docsRoot
    process.env.DEVECO_CLI_PATH = script
    const tools = createTools()

    const results = await tools.get("harmony_docs_search")!.execute(
      { keywords: ["Navigation"] },
      { signal: new AbortController().signal },
    )
    expect(results).toEqual([
      expect.objectContaining({ title: "Fallback doc", documentId: "fallback/doc" }),
    ])
  })

  it("inspects and sets local toolchain configuration", async () => {
    const home = mkdtempSync(join(tmpdir(), "{{SECRET_9v7m2qka}}"))
    const studio = mkdtempSync(join(tmpdir(), "{{SECRET_w8n3r5tc}}"))
    dirs.push(home, studio)
    process.env.DSH_HOME = home
    const tools = createTools()

    await tools.get("harmony_config")!.execute(
      { action: "set", field: "studio", value: studio },
      { signal: new AbortController().signal },
    )
    const result = (await tools.get("harmony_config")!.execute(
      { action: "get" },
      { signal: new AbortController().signal },
    )) as { path: string; config: { devecoHome?: string } }
    expect(result.path).toBe(join(home, "plugin-data", "dsh-harmony", "config.json"))
    expect(result.config.devecoHome).toBe(studio)
  })

  it("executes harmony_device_list through HDC first", async () => {
    const { script } = fakeHdc()
    process.env.HDC_PATH = script
    const tools = new Map<string, RegisteredTool>()
    apply({
      tools: { register: (tool: RegisteredTool) => tools.set(tool.name, tool) },
      skills: { register: () => undefined },
      inject: () => () => {},
    } as never)
    const tool = tools.get("harmony_device_list")
    expect(tool).toBeDefined()
    const result = await tool!.execute({}, { signal: new AbortController().signal })
    expect(result).toEqual([
      expect.objectContaining({
        serial: "127.0.0.1:5555",
        name: "Emulator",
        status: "Connected",
      }),
    ])
  })

  it("finds and clicks UI elements by selector through HDC", async () => {
    const { script } = fakeHdc()
    process.env.HDC_PATH = script
    process.env.HDC_FAKE_LAYOUT = JSON.stringify({
      attributes: { type: "root" },
      children: [
        {
          attributes: {
            focused: "true",
            hostWindowId: "11",
            id: "session11",
            type: "WindowScene",
            visible: "true",
          },
          children: [
            {
              attributes: {
                bounds: "[100,200][500,320]",
                clickable: "true",
                hostWindowId: "11",
                id: "settings-entry",
                text: "Settings",
                type: "Button",
                visible: "true",
              },
              children: [],
            },
          ],
        },
      ],
    })
    const tools = createTools()
    const found = (await tools.get("harmony_ui_find")!.execute(
      { selector: "text=Settings", timeoutMs: 50 },
      { signal: new AbortController().signal },
    )) as { nodes: Array<{ id: string; centerX: number; centerY: number }> }
    expect(found.nodes).toEqual([
      expect.objectContaining({ id: "settings-entry", centerX: 300, centerY: 260 }),
    ])

    const clicked = await tools.get("harmony_ui_click")!.execute(
      { selector: "id=settings-entry" },
      { signal: new AbortController().signal },
    )
    expect(clicked).toMatchObject({ x: 300, y: 260 })
  })

  it("uses the DSH session cwd when project paths are omitted", async () => {
    const project = projectFixture()
    const { script } = fakeCli()
    process.env.DEVECO_CLI_PATH = script
    const tools = createTools()
    const exec = {
      signal: new AbortController().signal,
      agent: { session: { header: { cwd: project } } },
    }

    const detected = await tools.get("harmony_project")!.execute({}, exec)
    expect(detected).toMatchObject({ root: project, bundleName: "com.example.demo" })

    const detectedRelative = await tools.get("harmony_project")!.execute({ path: "." }, exec)
    expect(detectedRelative).toMatchObject({ root: project })

    const built = await tools.get("harmony_build")!.execute({}, exec)
    expect(built).toMatchObject({ project })
  })

  it("rejects screenshot output outside the DSH screenshot directory", async () => {
    const home = mkdtempSync(join(tmpdir(), "dsh-harmony-home-"))
    dirs.push(home)
    process.env.DSH_HOME = home
    const tools = createTools()
    await expect(
      tools.get("harmony_screenshot")!.execute(
        { output: join(home, "outside.png") },
        { signal: new AbortController().signal },
      ),
    ).rejects.toThrowError(/截图路径/)
  })

  it("runs check arkts in the DSH session cwd", async () => {
    const project = projectFixture()
    const assets = fakeArktsAssets()
    const studio = fakeStudio()
    process.env.DSH_HARMONY_DOCS_ROOT = assets.root
    process.env.DEVECO_CLI_STUDIO_PATH = studio.app
    const cwdFile = join(project, "seen-cwd.txt")
    process.env.CWD_FILE = cwdFile
    const tools = createTools()
    const result = await tools.get("harmony_check_arkts")!.execute(
      {},
      {
        signal: new AbortController().signal,
        agent: { session: { header: { cwd: project } } },
      },
    )
    expect(result).toMatchObject({ provider: "direct" })
    expect(realpathSync(readFileSync(cwdFile, "utf8"))).toBe(realpathSync(project))
  })
})
