import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { DevecoCli } from "../src/deveco-cli.js"

const dirs: string[] = []

function pngHeader(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(24)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0)
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  return buffer
}

function fakeCli(): { dir: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-deveco-"))
  dirs.push(dir)
  const script = join(dir, "fake-devecocli.cjs")
  writeFileSync(
    script,
    `
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.DEVECO_ARGS_LOG) fs.appendFileSync(process.env.DEVECO_ARGS_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "--version") {
  console.log("1.3.12");
} else if (args[0] === "device" && args[1] === "list") {
  console.log(JSON.stringify({ devices: [{ serial: "127.0.0.1:5555", name: "Phone", status: "Connected" }] }));
} else if (args[0] === "ui" && args[1] === "screenshot") {
  const path = args[args.indexOf("--path") + 1];
  const buffer = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1920, 20);
  fs.mkdirSync(require("node:path").dirname(path), { recursive: true });
  fs.writeFileSync(path, buffer);
  console.log("saved");
} else if (args[0] === "ui" && args[1] === "find") {
  console.log(JSON.stringify({ type: "Button", text: "Settings", bounds: [1, 2, 3, 4] }));
} else if (args[0] === "auth" && args[1] === "status") {
  console.log("Not logged in");
} else if (args[0] === "signature" && args[1] === "generate") {
  console.log("signature-ok");
} else {
  console.log("ok");
}
`,
  )
  return { dir, script }
}

afterEach(() => {
  delete process.env.DEVECO_ARGS_LOG
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function projectFixture(dir: string): void {
  mkdirSync(join(dir, "AppScope"), { recursive: true })
  writeFileSync(join(dir, "AppScope", "app.json5"), `{ "app": { "bundleName": "com.example.demo" } }`)
  writeFileSync(join(dir, "build-profile.json5"), `{ "app": { "products": [{ "name": "default" }] }, "modules": [{ "name": "entry" }] }`)
  writeFileSync(join(dir, "oh-package.json5"), `{ "name": "demo" }`)
}

describe("DevecoCli adapter", () => {
  it("reads version and normalizes device list JSON", async () => {
    const { dir, script } = fakeCli()
    const cli = new DevecoCli({ executable: script, cwd: dir })
    expect(await cli.version()).toBe("1.3.12")
    expect(await cli.deviceList()).toEqual([
      {
        serial: "127.0.0.1:5555",
        status: "Connected",
        name: "Phone",
        model: undefined,
        manufacturer: undefined,
        connection: undefined,
        apiVersion: undefined,
        osVersion: undefined,
        raw: { serial: "127.0.0.1:5555", name: "Phone", status: "Connected" },
      },
    ])
  })

  it("captures a screenshot and reads its dimensions", async () => {
    const { dir, script } = fakeCli()
    const cli = new DevecoCli({ executable: script, cwd: dir })
    const output = join(dir, "shots", "screen.png")
    const shot = await cli.screenshot({ device: "127.0.0.1:5555", output })
    expect(shot.path).toBe(output)
    expect(shot.width).toBe(1080)
    expect(shot.height).toBe(1920)
    expect(shot.bytes).toBe(24)
    expect(shot.source).toBe("devecocli")
  })

  it("builds inside a detected project", async () => {
    const { dir, script } = fakeCli()
    projectFixture(dir)
    const cli = new DevecoCli({ executable: script, cwd: dir })
    const result = await cli.build({ project: dir, product: "default", modules: ["entry"] })
    expect(result.project).toBe(dir)
    expect(result.output).toContain("ok")
  })

  it("passes signing, debug-line and hot-reload options without duplicating selectors", async () => {
    const { dir, script } = fakeCli()
    projectFixture(dir)
    const log = join(dir, "args.log")
    process.env.DEVECO_ARGS_LOG = log
    const cli = new DevecoCli({ executable: script, cwd: dir })

    await cli.build({
      project: dir,
      signingConfig: "release",
      debugLine: true,
    })
    await cli.runApp({
      project: dir,
      apply: "quickfix.json",
      hotreload: "stop",
      hotreloadApply: "hot.json",
      debugLine: true,
    })
    await cli.uiFind({ selector: "text=Settings", window: "11", device: "dev" })

    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[])
    expect(calls[0]).toEqual(expect.arrayContaining(["--signing-config", "release", "--debug-line"]))
    expect(calls[1]).toEqual(expect.arrayContaining(["--apply", "quickfix.json", "--hotreload", "stop", "--hotreload-apply", "hot.json", "--debug-line"]))
    expect(calls[2]).toEqual(["ui", "find", "text=Settings", "--format", "json", "--window", "11", "--device", "dev"])
  })

  it("checks auth status and generates signatures without running login", async () => {
    const { dir, script } = fakeCli()
    projectFixture(dir)
    const log = join(dir, "args.log")
    process.env.DEVECO_ARGS_LOG = log
    const cli = new DevecoCli({ executable: script, cwd: dir })

    await expect(cli.authStatus()).resolves.toMatchObject({
      loggedIn: false,
      output: "Not logged in",
    })
    await cli.signatureGenerate({
      project: dir,
      force: true,
      teamId: "team",
      product: "default",
      type: "release",
    })

    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[])
    expect(calls[0]).toEqual(["auth", "status"])
    expect(calls[1]).toEqual([
      "signature",
      "generate",
      "--force",
      "--team-id",
      "team",
      "--product",
      "default",
      "--type",
      "release",
    ])
  })
})
