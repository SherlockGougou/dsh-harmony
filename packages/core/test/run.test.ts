import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { runDirect } from "../src/run.js"

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function projectFixture(): string {
  const root = tempDir("dsh-harmony-run-project-")
  mkdirSync(join(root, "AppScope"), { recursive: true })
  mkdirSync(join(root, "entry", "src", "main"), { recursive: true })
  mkdirSync(join(root, "entry", "build", "default", "outputs", "default"), { recursive: true })
  writeFileSync(join(root, "AppScope", "app.json5"), `{ "app": { "bundleName": "com.example.demo" } }`)
  writeFileSync(
    join(root, "build-profile.json5"),
    `{ "app": { "products": [{ "name": "default" }] }, "modules": [{ "name": "entry", "srcPath": "./entry" }] }`,
  )
  writeFileSync(join(root, "oh-package.json5"), `{ "name": "demo" }`)
  writeFileSync(
    join(root, "entry", "src", "main", "module.json5"),
    `{ "module": { "type": "entry", "abilities": [{ "name": "EntryAbility" }] } }`,
  )
  writeFileSync(join(root, "entry", "build", "default", "outputs", "default", "entry-default-unsigned.hap"), "hap")
  return root
}

function fakeHdc(): { script: string; log: string } {
  const dir = tempDir("dsh-harmony-run-hdc-")
  const log = join(dir, "calls.jsonl")
  const script = join(dir, "hdc.cjs")
  writeFileSync(
    script,
    `
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args[0] === "version") console.log("Ver: 3.2.0f");
else if (args[0] === "list") console.log("127.0.0.1:5555\\t\\tUSB\\tConnected\\tPhone");
else console.log("ok");
`,
  )
  chmodSync(script, 0o755)
  return { script, log }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("direct run", () => {
  it("installs the built hap and starts the ability through HDC", async () => {
    const project = projectFixture()
    const { script, log } = fakeHdc()
    const result = await runDirect({
      project,
      skipBuild: true,
      env: { ...process.env, HDC_PATH: script },
    })

    expect(result).toMatchObject({ project, provider: "direct" })
    const calls = readFileSync(log, "utf8")
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as string[])
    expect(calls).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(["-t", "127.0.0.1:5555", "install", "-r"]),
        expect.arrayContaining(["-t", "127.0.0.1:5555", "shell", "aa", "start", "-a", "EntryAbility"]),
      ]),
    )
  })

  it("rejects apply/hotreload because they need the devecocli backend", async () => {
    const project = projectFixture()
    const { script } = fakeHdc()
    await expect(
      runDirect({ project, skipBuild: true, apply: "changes.txt", env: { ...process.env, HDC_PATH: script } }),
    ).rejects.toThrowError(/devecocli/)
    await expect(
      runDirect({ project, skipBuild: true, hotreload: "start", env: { ...process.env, HDC_PATH: script } }),
    ).rejects.toThrowError(/devecocli/)
    await expect(
      runDirect({ project, skipBuild: true, hotreloadApply: "changes.txt", env: { ...process.env, HDC_PATH: script } }),
    ).rejects.toThrowError(/devecocli/)
    await expect(
      runDirect({ project, skipBuild: true, debugLine: true, env: { ...process.env, HDC_PATH: script } }),
    ).rejects.toThrowError(/devecocli/)
  })

  it("reports no device without attempting install", async () => {
    const project = projectFixture()
    const dir = tempDir("dsh-harmony-run-empty-")
    const script = join(dir, "hdc.cjs")
    writeFileSync(
      script,
      `const args=process.argv.slice(2); if(args[0]==="version") console.log("Ver: 3.2.0f"); else console.log("[Empty]");`,
    )
    chmodSync(script, 0o755)
    await expect(
      runDirect({ project, skipBuild: true, env: { ...process.env, HDC_PATH: script, DSH_HOME: dir } }),
    ).rejects.toThrowError(/没有已连接/)
  })
})
