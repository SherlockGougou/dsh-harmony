import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  uiClick,
  uiDoubleClick,
  uiFind,
  uiLongClick,
  uiPressKey,
  uiSwipe,
  uiText,
} from "../src/ui-actions.js"

const dirs: string[] = []

function tempDirectory(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(directory)
  return directory
}

function layout(): unknown {
  return {
    attributes: { bounds: "[0,0][1080,2400]", type: "root" },
    children: [
      {
        attributes: {
          bounds: "[0,100][1080,2400]",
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
              id: "nav-search",
              text: "Search",
              type: "Button",
              visible: "true",
            },
            children: [],
          },
          {
            attributes: {
              bounds: "[100,400][500,520]",
              clickable: "true",
              hostWindowId: "11",
              id: "field-name",
              text: "Name",
              type: "TextInput",
              visible: "true",
            },
            children: [],
          },
          {
            attributes: {
              bounds: "[600,1800][1000,1900]",
              hostWindowId: "11",
              id: "list-end",
              scrollable: "true",
              type: "List",
              visible: "true",
            },
            children: [],
          },
        ],
      },
    ],
  }
}

function fakeHdc(): { home: string; env: NodeJS.ProcessEnv; log: string } {
  const home = tempDirectory("dsh-harmony-ui-actions-")
  const script = join(home, "fake-hdc.cjs")
  const log = join(home, "args.log")
  writeFileSync(
    script,
    `
const fs = require("node:fs")
const path = require("node:path")
const args = process.argv.slice(2)
if (process.env.HDC_ARGS_LOG) fs.appendFileSync(process.env.HDC_ARGS_LOG, JSON.stringify(args) + "\\n")
if (args[0] === "version") { console.log("Ver: 3.2.0f"); process.exit(0) }
if (args[0] === "list" && args[1] === "targets") {
  console.log("fake-serial\\t\\tUSB\\tConnected\\tPhone")
  process.exit(0)
}
if (args[0] === "-t" && args[2] === "file" && args[3] === "recv") {
  const local = args[5]
  fs.mkdirSync(path.dirname(local), { recursive: true })
  fs.writeFileSync(local, process.env.HDC_FAKE_LAYOUT || "{}")
  process.exit(0)
}
process.exit(0)
`,
    "utf8",
  )
  chmodSync(script, 0o755)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    DSH_HOME: join(home, ".dsh"),
    PATH: join(home, "empty-bin"),
    HDC_PATH: script,
    HDC_ARGS_LOG: log,
    HDC_FAKE_LAYOUT: JSON.stringify(layout()),
  }
  return { home, env, log }
}

function readArgs(log: string): string[][] {
  if (!existsSync(log)) return []
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("UI actions", () => {
  it("finds a focused-window node and reports its bounds", async () => {
    const { env } = fakeHdc()
    const result = await uiFind({ env, selector: "text=Search", timeoutMs: 50 })
    expect(result.nodes).toHaveLength(1)
    expect(result.nodes[0]).toMatchObject({
      text: "Search",
      id: "nav-search",
      centerX: 300,
      centerY: 260,
      clickable: true,
    })
  })

  it("resolves selector targets for click, text and double-click", async () => {
    const { env, log } = fakeHdc()
    await uiClick({ env, selector: "text=Search" })
    await uiText({ env, selector: "id=field-name", text: "hello" })
    await uiDoubleClick({ env, id: "nav-search" })

    const args = readArgs(log)
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "uitest",
      "uiInput",
      "click",
      "300",
      "260",
    ])
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "uitest",
      "uiInput",
      "doubleClick",
      "300",
      "260",
    ])
    expect(
      args.some(
        (entry) =>
          entry[3] === "uitest" &&
          entry[4] === "uiInput" &&
          entry[5] === "inputText" &&
          entry[6] === "300" &&
          entry[7] === "460" &&
          entry[8]?.includes("base64 -d"),
      ),
    ).toBe(true)
  })

  it("resolves start/end selectors for swipe and supports press-key aliases", async () => {
    const { env, log } = fakeHdc()
    await uiSwipe({
      env,
      start: "text=Search",
      end: "id=list-end",
      speed: 1_500,
    })
    await uiPressKey({ env, keys: ["back"] })

    const args = readArgs(log)
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "uitest",
      "uiInput",
      "swipe",
      "300",
      "260",
      "800",
      "1850",
      "1500",
    ])
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "uitest",
      "uiInput",
      "keyEvent",
      "Back",
    ])
  })

  it("validates target modes and reports long-click duration behavior", async () => {
    const { env } = fakeHdc()
    await expect(
      uiClick({ env, x: 1, y: 2, selector: "text=Search" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" })

    const result = await uiLongClick({ env, selector: "text=Search", durationMs: 2_000 })
    expect(result).toMatchObject({ x: 300, y: 260, durationMs: 2_000 })
    expect(result.warning).toContain("系统默认")
  })
})
