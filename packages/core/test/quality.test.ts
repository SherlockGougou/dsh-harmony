import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { checkCompatDirect, checkLintDirect } from "../src/quality.js"

const dirs: string[] = []

function tempDirectory(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(directory)
  return directory
}

function fixture(): {
  project: string
  env: NodeJS.ProcessEnv
  log: string
} {
  const root = tempDirectory("dsh-harmony-quality-")
  const project = join(root, "project")
  const studio = join(root, "DevEco-Studio-26.0.0.app")
  const contents = join(studio, "Contents")
  const log = join(root, "calls.log")
  mkdirSync(join(project, "entry"), { recursive: true })
  writeFileSync(join(project, "build-profile.json5"), JSON.stringify({
    app: { products: [{ name: "default" }] },
    modules: [{ name: "entry", srcPath: "./entry" }],
  }))
  writeFileSync(join(project, "entry", "Entry.ets"), "export const value = 1")
  mkdirSync(join(contents, "sdk"), { recursive: true })
  mkdirSync(join(contents, "tools", "node", "bin"), { recursive: true })
  symlinkSync(process.execPath, join(contents, "tools", "node", "bin", "node"))
  writeFileSync(join(contents, "Info.plist"), "test")
  const lint = join(contents, "plugins", "codelinter", "run", "index.js")
  mkdirSync(join(contents, "plugins", "codelinter", "run"), { recursive: true })
  writeFileSync(
    lint,
    `
const fs = require("node:fs")
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: "lint", args: process.argv.slice(2) }) + "\\n")
console.log(JSON.stringify([{ filePath: "entry/Entry.ets", messages: [] }]))
`,
  )
  const cleanup = join(contents, "plugins", "harmony", "arkanalyzer-apiscan")
  mkdirSync(cleanup, { recursive: true })
  writeFileSync(
    join(cleanup, "api-change-scan.js"),
    `
const fs = require("node:fs")
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: "compat", args: process.argv.slice(2) }) + "\\n")
console.log("compat-ok")
`,
  )
  chmodSync(lint, 0o755)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    DSH_HOME: join(root, ".dsh"),
    PATH: join(root, "empty-bin"),
    DEVECO_CLI_STUDIO_PATH: studio,
  }
  return { project, env, log }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("direct quality checks", () => {
  it("runs Code Linter with project-relative paths", async () => {
    const { project, env, log } = fixture()
    const result = await checkLintDirect({
      project,
      env,
      paths: ["entry/Entry.ets"],
      format: "json",
    })
    expect(result).toMatchObject({ provider: "direct" })
    expect(result.report).toEqual([
      { filePath: "entry/Entry.ets", messages: [] },
    ])
    const call = JSON.parse(readFileSync(log, "utf8").trim())
    expect(call.tool).toBe("lint")
    expect(call.args).toEqual(expect.arrayContaining([join(project, "entry", "Entry.ets"), "--format", "json"]))
  })

  it("runs API compatibility scan with module paths and versions", async () => {
    const { project, env, log } = fixture()
    const result = await checkCompatDirect({
      project,
      env,
      startVersion: "HarmonyOS_5.0.0(12)_Release",
      endVersion: "HarmonyOS_26.0.0_Release",
    })
    expect(result.output).toContain("compat-ok")
    const call = JSON.parse(readFileSync(log, "utf8").trim())
    expect(call.tool).toBe("compat")
    expect(call.args).toEqual(
      expect.arrayContaining([
        "--startVersion",
        "HarmonyOS_5.0.0(12)_Release",
        "--endVersion",
        "HarmonyOS_26.0.0_Release",
        "--modulePaths",
        join(project, "entry"),
      ]),
    )
  })

  it("rejects paths outside the project and missing compat versions", async () => {
    const { project, env } = fixture()
    await expect(
      checkLintDirect({ project, env, paths: [join(project, "..", "outside.ets")] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" })
    await expect(
      checkCompatDirect({ project, env, startVersion: "", endVersion: "x" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" })
  })
})
