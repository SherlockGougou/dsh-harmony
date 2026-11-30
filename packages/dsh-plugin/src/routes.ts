import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { extname, isAbsolute, join, relative, sep } from "node:path"
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  captureScreenshotPreferHdc,
  listDevicesPreferHdc,
  screenshotRoot,
  type ScreenshotResult,
} from "@dsh-harmony/core"
import { ChargingAwakeManager } from "./charging-awake.js"

interface WebServerLike {
  register(input: {
    kind: "prefix" | "exact"
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): () => void
}

interface HostScope {
  webServer: WebServerLike
  effect: (fn: () => () => void, label?: string) => void
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  })
  res.end(body)
}

function sendError(res: ServerResponse, status: number, message: string): void {
  sendJson(res, status, { ok: false, error: { message } })
}

function nextPath(root: string, extension: "png" | "jpeg"): string {
  mkdirSync(root, { recursive: true })
  return join(root, `device-${Date.now()}.${extension}`)
}

function previewKey(device?: string): string {
  const value = device ?? "default"
  const readable = value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "device"
  const digest = createHash("sha256").update(value).digest("hex").slice(0, 8)
  return `${readable}-${digest}`
}

function legacyPreviewKey(device?: string): string {
  const value = (device ?? "default").replace(/[^a-zA-Z0-9._-]/g, "_")
  return value.slice(0, 120) || "default"
}

const activePreviewFiles = new Set<string>()

function pruneTransientPreviews(directory: string): void {
  try {
    for (const name of readdirSync(directory)) {
      const transient = name.startsWith(".tmp-") || /\.latest\.(png|jpeg)\.backup-/i.test(name)
      const path = join(directory, name)
      if (!transient || activePreviewFiles.has(path)) continue
      try {
        if (Date.now() - statSync(path).mtimeMs < 10 * 60_000) continue
      } catch {
        continue
      }
      rmSync(path, { force: true })
    }
  } catch {
    // 陈旧临时文件清理失败不应阻塞新的预览。
  }
}

function replaceFile(source: string, destination: string): void {
  try {
    renameSync(source, destination)
    return
  } catch (error) {
    if (!existsSync(destination)) throw error
  }

  const backup = `${destination}.backup-${randomUUID()}`
  try {
    renameSync(destination, backup)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      renameSync(source, destination)
      return
    }
    throw error
  }
  try {
    renameSync(source, destination)
  } catch (error) {
    try {
      renameSync(backup, destination)
    } catch {
      // 保留原始替换错误；恢复失败时备份文件仍在同一目录内可供人工恢复。
    }
    throw error
  }
  rmSync(backup, { force: true })
}

function prunePreviews(directory: string, current: string): void {
  const limit = 8
  try {
    const entries = readdirSync(directory)
      .filter((name) => /\.latest\.(png|jpeg)$/i.test(name))
      .map((name) => {
        const path = join(directory, name)
        return { path, modified: statSync(path).mtimeMs }
      })
      .sort((left, right) => right.modified - left.modified)
    let kept = entries.some((entry) => entry.path === current) ? 1 : 0
    for (const entry of entries) {
      if (entry.path === current) continue
      if (kept < limit) {
        kept += 1
        continue
      }
      rmSync(entry.path, { force: true })
    }
  } catch {
    // 清理失败不应影响本次已经抓取成功的预览。
  }
}

/**
 * 刷新只保留每台设备的一帧预览，并对整个预览目录限制最多 8 帧。
 * 响应直接携带本次截图的字节，避免后续读取稳定路径时被另一次刷新覆盖。
 */
async function capturePreview(
  device?: string,
): Promise<ScreenshotResult & { capturedAt: number; data: string }> {
  const root = screenshotRoot()
  const directory = join(root, "previews")
  mkdirSync(directory, { recursive: true })

  const key = previewKey(device)
  const temporary = join(directory, `.tmp-${key}-${Date.now()}-${randomUUID()}`)
  const pngPath = `${temporary}.png`
  const jpegPath = `${temporary}.jpeg`
  pruneTransientPreviews(directory)
  activePreviewFiles.add(pngPath)
  activePreviewFiles.add(jpegPath)
  try {
    const result = await captureScreenshotPreferHdc({ device, output: pngPath })
    const bytes = readFileSync(result.path)
    const extension = extname(result.path).toLowerCase() === ".png" ? "png" : "jpeg"
    const stable = join(directory, `${key}.latest.${extension}`)
    replaceFile(result.path, stable)
    rmSync(join(directory, `${key}.latest.${extension === "png" ? "jpeg" : "png"}`), { force: true })
    const legacy = legacyPreviewKey(device)
    for (const oldExtension of ["png", "jpeg"]) {
      const old = join(directory, `${legacy}.latest.${oldExtension}`)
      if (old !== stable) rmSync(old, { force: true })
    }
    prunePreviews(directory, stable)
    return {
      ...result,
      path: stable,
      bytes: bytes.length,
      capturedAt: Date.now(),
      data: bytes.toString("base64"),
    }
  } finally {
    rmSync(pngPath, { force: true })
    rmSync(jpegPath, { force: true })
    activePreviewFiles.delete(pngPath)
    activePreviewFiles.delete(jpegPath)
  }
}

async function capture(device?: string): Promise<ScreenshotResult> {
  const root = screenshotRoot()
  const output = nextPath(root, "png")
  return await captureScreenshotPreferHdc({ device, output })
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function imageFile(root: string, path: string): { path: string; size: number } | undefined {
  try {
    const realRoot = realpathSync(root)
    const entry = lstatSync(path)
    if (entry.isSymbolicLink() || !entry.isFile()) return undefined
    const realPath = realpathSync(path)
    if (!isInside(realRoot, realPath)) return undefined
    return { path: realPath, size: statSync(realPath).size }
  } catch {
    return undefined
  }
}

function sendImage(res: ServerResponse, path: string): void {
  const image = imageFile(screenshotRoot(), path)
  if (!image) {
    sendError(res, 404, "截图不存在")
    return
  }
  const extension = extname(image.path).toLowerCase()
  res.writeHead(200, {
    "content-type": extension === ".png" ? "image/png" : "image/jpeg",
    "content-length": image.size,
    "cache-control": "no-store",
  })
  const stream = createReadStream(image.path)
  stream.on("error", () => {
    if (!res.headersSent) sendError(res, 404, "截图不存在")
    else res.destroy()
  })
  stream.pipe(res)
}

export function registerDeviceRoutes(scope: HostScope): () => void {
  const chargingAwake = new ChargingAwakeManager()
  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    try {
      if (url.pathname === "/harmony/device/list" && req.method === "POST") {
        sendJson(res, 200, { ok: true, value: await listDevicesPreferHdc() })
        return
      }
      if (url.pathname === "/harmony/device/capture" && req.method === "POST") {
        const device = url.searchParams.get("device") || undefined
        sendJson(res, 200, { ok: true, value: await capture(device) })
        return
      }
      if (url.pathname === "/harmony/device/preview" && req.method === "POST") {
        const device = url.searchParams.get("device") || undefined
        sendJson(res, 200, { ok: true, value: await capturePreview(device) })
        return
      }
      if (url.pathname === "/harmony/device/awake" && (req.method === "GET" || req.method === "POST")) {
        const device = url.searchParams.get("device")
        if (!device) {
          sendError(res, 400, "缺少设备 serial")
          return
        }
        if (req.method === "GET") {
          sendJson(res, 200, { ok: true, value: await chargingAwake.status(device) })
          return
        }
        const enabled = url.searchParams.get("enabled")
        if (enabled !== "true" && enabled !== "false") {
          sendError(res, 400, "enabled 必须是 true 或 false")
          return
        }
        sendJson(res, 200, {
          ok: true,
          value: await chargingAwake.set(device, enabled === "true"),
        })
        return
      }
      if (url.pathname === "/harmony/device/image" && req.method === "GET") {
        const path = url.searchParams.get("path")
        if (!path) {
          sendError(res, 400, "缺少截图路径")
          return
        }
        sendImage(res, path)
        return
      }
      sendError(res, 404, "未知设备接口")
    } catch (error) {
      sendError(res, 500, error instanceof Error ? error.message : String(error))
    }
  }

  const dispose = scope.webServer.register({ kind: "prefix", path: "/harmony/device", handler })
  return () => {
    chargingAwake.dispose()
    dispose()
  }
}
