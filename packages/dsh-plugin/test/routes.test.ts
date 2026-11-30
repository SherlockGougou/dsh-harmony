import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { basename, join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { registerDeviceRoutes } from "../src/routes.js"

type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>

const dirs: string[] = []
const originalDshHome = process.env.DSH_HOME
const originalHdcPath = process.env.HDC_PATH

afterEach(() => {
  if (originalDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalDshHome
  if (originalHdcPath === undefined) delete process.env.HDC_PATH
  else process.env.HDC_PATH = originalHdcPath
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixture(): { home: string; root: string } {
  const home = mkdtempSync(join(tmpdir(), "dsh-harmony-routes-"))
  dirs.push(home)
  process.env.DSH_HOME = home
  const root = join(home, "plugin-data", "dsh-harmony", "screenshots")
  mkdirSync(root, { recursive: true })
  return { home, root }
}

function markStale(path: string): void {
  const old = new Date(Date.now() - 20 * 60_000)
  utimesSync(path, old, old)
}

function fakeHdc(): string {
  const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-routes-hdc-"))
  dirs.push(dir)
  const script = join(dir, "hdc.cjs")
  writeFileSync(
    script,
    `
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const overrideFile = __filename + ".screen-override";
if (args[0] === "version") console.log("Ver: 3.2.0f");
else if (args[0] === "list") console.log("127.0.0.1:5555\\t\\tUSB\\tConnected\\tPhone");
else if (args[0] === "-t" && args[2] === "shell") {
  const command = args[3] || "";
  if (command === "hidumper -s BatteryService -a -i") {
    console.log("capacity: 80");
    console.log("chargingStatus: 2");
    console.log("pluggedType: 1");
  } else if (command === "hidumper -s PowerManagerService -a -s") {
    const override = fs.existsSync(overrideFile) ? fs.readFileSync(overrideFile, "utf8").trim() : "";
    console.log("PowerManagerService");
    console.log("ScreenOffTime: Timeout=30000ms" + (override ? "  OverrideTimeout=" + override + "ms" : ""));
  } else if (command.startsWith("power-shell timeout -o ")) {
    const value = command.slice("power-shell timeout -o ".length);
    fs.writeFileSync(overrideFile, value, "utf8");
    console.log("Override screen off time to " + value);
  } else if (command === "power-shell timeout -r") {
    if (fs.existsSync(overrideFile)) fs.rmSync(overrideFile);
    console.log("Restore screen off time");
  } else console.log("ok");
}
else if (args[0] === "-t" && args[2] === "file" && args[3] === "recv") {
  const local = args[5];
  const buffer = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1920, 20);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, buffer);
}
else console.log("ok");
`,
  )
  chmodSync(script, 0o755)
  return script
}

async function withRoutes(run: (base: string) => Promise<void>): Promise<void> {
  let handler: Handler | undefined
  const dispose = registerDeviceRoutes({
    webServer: {
      register(input: { kind: "prefix" | "exact"; path: string; handler: Handler }) {
        handler = input.handler
        return () => {}
      },
    },
    effect: () => () => {},
  })
  if (!handler) throw new Error("设备路由没有注册")

  const server = createServer((req, res) => {
    void handler!(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("测试服务器没有端口")
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
    dispose()
  }
}

describe("device image route", () => {
  it("serves a file inside the screenshot directory", async () => {
    const { root } = fixture()
    const file = join(root, "device-1.png")
    writeFileSync(file, "image-bytes")
    await withRoutes(async (base) => {
      const response = await fetch(
        `${base}/harmony/device/image?path=${encodeURIComponent(file)}`,
      )
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toBe("image/png")
      expect(await response.text()).toBe("image-bytes")
    })
  })

  it.skipIf(process.platform === "win32")("rejects symlinks and paths outside the screenshot directory", async () => {
    const { home, root } = fixture()
    const secret = join(home, "secret.txt")
    writeFileSync(secret, "secret")
    symlinkSync(secret, join(root, "leak.png"))

    const sibling = join(home, "plugin-data", "dsh-harmony", "screenshots-other")
    mkdirSync(sibling, { recursive: true })
    const siblingFile = join(sibling, "sibling.png")
    writeFileSync(siblingFile, "sibling")

    await withRoutes(async (base) => {
      for (const path of [join(root, "leak.png"), siblingFile]) {
        const response = await fetch(
          `${base}/harmony/device/image?path=${encodeURIComponent(path)}`,
        )
        expect(response.status).toBe(404)
        await expect(response.json()).resolves.toMatchObject({ ok: false })
      }
    })
  })
})

describe("device list route", () => {
  it("uses HDC first and returns its device status", async () => {
    fixture()
    process.env.HDC_PATH = fakeHdc()
    await withRoutes(async (base) => {
      const response = await fetch(`${base}/harmony/device/list`, { method: "POST" })
      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toMatchObject({
        ok: true,
        value: [
          expect.objectContaining({
            serial: "127.0.0.1:5555",
            status: "Connected",
            name: "Phone",
          }),
        ],
      })
    })
  })
})

describe("device capture route", () => {
  it("captures through HDC first", async () => {
    fixture()
    process.env.HDC_PATH = fakeHdc()
    await withRoutes(async (base) => {
      const response = await fetch(`${base}/harmony/device/capture`, { method: "POST" })
      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toMatchObject({
        ok: true,
        value: {
          source: "hdc",
          width: 1080,
          height: 1920,
        },
      })
    })
  })
})

describe("device preview route", () => {
  it("overwrites one latest frame per device instead of accumulating screenshots", async () => {
    const { root } = fixture()
    process.env.HDC_PATH = fakeHdc()
    const previews = join(root, "previews")
    const legacy = join(previews, "127.0.0.1_5555.latest.jpeg")
    mkdirSync(previews, { recursive: true })
    writeFileSync(legacy, "old")

    await withRoutes(async (base) => {
      const first = await fetch(
        `${base}/harmony/device/preview?device=${encodeURIComponent("127.0.0.1:5555")}`,
        { method: "POST" },
      )
      expect(first.status).toBe(200)
      const firstBody = await first.json() as {
        ok: true
        value: { path: string; capturedAt: number; data: string; width: number; height: number }
      }
      expect(firstBody.value.path).toContain(join("previews", "127.0.0.1_5555-"))
      expect(firstBody.value.path.endsWith(".latest.jpeg")).toBe(true)
      expect(firstBody.value.capturedAt).toEqual(expect.any(Number))
      expect(firstBody.value).toMatchObject({ width: 1080, height: 1920 })
      const returnedImage = Buffer.from(firstBody.value.data, "base64")
      expect(returnedImage.subarray(1, 4).toString("ascii")).toBe("PNG")

      const second = await fetch(
        `${base}/harmony/device/preview?device=${encodeURIComponent("127.0.0.1:5555")}`,
        { method: "POST" },
      )
      expect(second.status).toBe(200)
      const secondBody = await second.json() as { ok: true; value: { path: string } }
      expect(secondBody.value.path).toBe(firstBody.value.path)

      const files = readdirSync(join(root, "previews"))
      expect(files).toEqual([basename(firstBody.value.path)])
      expect(files).not.toContain(basename(legacy))
    })
  })

  it("caps the preview cache at eight frames", async () => {
    const { root } = fixture()
    process.env.HDC_PATH = fakeHdc()
    const previews = join(root, "previews")
    mkdirSync(previews, { recursive: true })
    for (let index = 0; index < 10; index += 1) {
      writeFileSync(join(previews, `stale-${index}.latest.jpeg`), "old")
    }
    writeFileSync(join(previews, ".tmp-crashed.jpeg"), "old")
    writeFileSync(join(previews, "other.latest.jpeg.backup-crashed"), "old")
    markStale(join(previews, ".tmp-crashed.jpeg"))
    markStale(join(previews, "other.latest.jpeg.backup-crashed"))

    await withRoutes(async (base) => {
      const response = await fetch(
        `${base}/harmony/device/preview?device=${encodeURIComponent("127.0.0.1:5555")}`,
        { method: "POST" },
      )
      expect(response.status).toBe(200)
      const body = await response.json() as { ok: true; value: { path: string } }
      const files = readdirSync(previews)
      expect(files).toHaveLength(8)
      expect(files).toContain(basename(body.value.path))
      expect(files.some((name) => name.startsWith(".tmp-"))).toBe(false)
      expect(files.some((name) => name.includes(".backup-"))).toBe(false)
    })
  })
})

describe("charging awake route", () => {
  it("enables and disables the screen timeout override", async () => {
    fixture()
    process.env.HDC_PATH = fakeHdc()
    await withRoutes(async (base) => {
      const device = "127.0.0.1:5555"

      const initial = await fetch(
        `${base}/harmony/device/awake?device=${encodeURIComponent(device)}`,
      )
      expect(initial.status).toBe(200)
      await expect(initial.json()).resolves.toMatchObject({
        ok: true,
        value: {
          enabled: false,
          active: false,
          charging: true,
          capacity: 80,
        },
      })

      const enabled = await fetch(
        `${base}/harmony/device/awake?device=${encodeURIComponent(device)}&enabled=true`,
        { method: "POST" },
      )
      expect(enabled.status).toBe(200)
      await expect(enabled.json()).resolves.toMatchObject({
        ok: true,
        value: {
          enabled: true,
          active: true,
          charging: true,
        },
      })

      const disabled = await fetch(
        `${base}/harmony/device/awake?device=${encodeURIComponent(device)}&enabled=false`,
        { method: "POST" },
      )
      expect(disabled.status).toBe(200)
      await expect(disabled.json()).resolves.toMatchObject({
        ok: true,
        value: {
          enabled: false,
          active: false,
        },
      })
    })
  })

  it("requires a device and a boolean enabled value", async () => {
    fixture()
    process.env.HDC_PATH = fakeHdc()
    await withRoutes(async (base) => {
      const missing = await fetch(`${base}/harmony/device/awake`)
      expect(missing.status).toBe(400)

      const invalid = await fetch(
        `${base}/harmony/device/awake?device=${encodeURIComponent("127.0.0.1:5555")}&enabled=yes`,
        { method: "POST" },
      )
      expect(invalid.status).toBe(400)
    })
  })
})
