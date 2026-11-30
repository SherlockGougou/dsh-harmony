import React, { useEffect, useRef, useState } from "react"

type Device = {
  serial: string
  status?: string
  name?: string
  model?: string
  deviceType?: string
}

type Shot = {
  path: string
  width?: number
  height?: number
  bytes?: number
  source?: string
  capturedAt?: number
}

type PreviewResponse = Shot & {
  capturedAt: number
  data: string
}

type Preview = Shot & {
  blob: Blob
  url: string
}

type AwakeState = {
  device: string
  enabled: boolean
  active: boolean
  charging: boolean
  capacity?: number
  checkedAt?: number
  error?: string
}

type Busy = "refresh" | "copy" | "attach" | "awake" | null
type Tone = "success" | "warning" | "error" | "idle"

const h = React.createElement
const BORDER = "var(--dsw-alias-border-l1, rgba(127,127,127,.24))"
const BORDER_STRONG = "var(--dsw-alias-border-l2, rgba(127,127,127,.34))"
const BG_LAYER = "var(--dsw-alias-bg-layer-1, rgba(127,127,127,.045))"
const BG_CONTROL = "var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))"
const BG_HOVER = "var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14))"
const TRACK_OFF = "rgba(127,127,127,.3)"
const TEXT_PRIMARY = "var(--dsw-alias-label-primary, inherit)"
const TEXT_SECONDARY = "var(--dsw-alias-label-secondary, rgba(127,127,127,.9))"
const TEXT_TERTIARY = "var(--dsw-alias-label-tertiary, rgba(127,127,127,.72))"
const BRAND = "var(--dsw-alias-brand-primary, #4f66e8)"
const ON_BRAND = "var(--dsw-alias-label-on-color, #fff)"
const ERROR = "var(--dsw-alias-state-error-primary, #d84a4a)"
const SUCCESS = "var(--dsw-alias-state-success-primary, #21a366)"
const WARNING = "var(--dsw-alias-state-warn-primary, #d99024)"
const IDLE = "var(--dsw-alias-state-idle-primary, #8a8f98)"

async function post(path: string): Promise<any> {
  const response = await fetch(path, { method: "POST", headers: { accept: "application/json" } })
  const body = await response.json().catch(() => undefined)
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error?.message || `HTTP ${response.status}`)
  }
  return body.value
}

async function get(path: string): Promise<any> {
  const response = await fetch(path, { method: "GET", headers: { accept: "application/json" } })
  const body = await response.json().catch(() => undefined)
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error?.message || `HTTP ${response.status}`)
  }
  return body.value
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value)
}

function normalizedStatus(status?: string): string {
  return status?.trim().toLowerCase() ?? ""
}

function isReady(status?: string): boolean {
  const value = normalizedStatus(status)
  return value === "" || value === "connected" || value === "ready" || value === "device"
}

function statusLabel(status?: string): string {
  switch (normalizedStatus(status)) {
    case "connected":
    case "ready":
    case "device":
      return "已连接"
    case "unauthorized":
      return "未授权"
    case "offline":
      return "离线"
    case "":
      return "状态未知"
    default:
      return status ?? "状态未知"
  }
}

function statusHint(status?: string): string {
  switch (normalizedStatus(status)) {
    case "unauthorized":
      return "请在设备上解锁并允许 USB 调试，然后重新连接。"
    case "offline":
      return "设备当前离线，请重新连接后刷新。"
    default:
      return "设备当前不可用，请检查连接后刷新。"
  }
}

function toneColor(tone: Tone): string {
  switch (tone) {
    case "success":
      return SUCCESS
    case "warning":
      return WARNING
    case "error":
      return ERROR
    default:
      return IDLE
  }
}

function deviceLabel(device: Device): string {
  const name = device.name || device.model || device.serial
  const status = isReady(device.status) ? undefined : statusLabel(device.status)
  return [name, device.serial === name ? undefined : device.serial, status].filter(Boolean).join(" · ")
}

function sourceLabel(source: string | undefined): string | undefined {
  if (!source) return undefined
  if (source.toLowerCase() === "hdc") return "HDC"
  if (source.toLowerCase() === "devecocli") return "devecocli"
  return source
}

function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "device"
}

function clockLabel(value?: number): string {
  const date = new Date(value ?? Date.now())
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function screenshotFileName(shot: Shot, device?: string): string {
  const extension = /\.png$/i.test(shot.path) ? "png" : "jpeg"
  const date = new Date(shot.capturedAt ?? Date.now())
  const pad = (part: number) => String(part).padStart(2, "0")
  const stamp = [
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`,
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
  ].join("-")
  return `harmony-${safeFilePart(device ?? "device")}-${stamp}.${extension}`
}

function downloadBlob(blob: Blob, name: string): void {
  const href = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.href = href
    link.download = name
    link.style.display = "none"
    document.body.appendChild(link)
    try {
      link.click()
    } finally {
      link.remove()
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(href), 0)
  }
}

function previewBlob(shot: PreviewResponse): Blob {
  try {
    const binary = atob(shot.data)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }
    return new Blob([bytes], { type: /\.png$/i.test(shot.path) ? "image/png" : "image/jpeg" })
  } catch {
    throw new Error("预览图像数据无效")
  }
}

async function clipboardPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob
  if (typeof createImageBitmap !== "function") throw new Error("当前环境无法转换剪贴板图片格式")
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("当前环境无法创建图片画布")
    context.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => value ? resolve(value) : reject(new Error("截图转换为 PNG 失败")),
        "image/png",
      )
    })
  } finally {
    bitmap.close()
  }
}

async function copyImage(blob: Blob): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("当前环境不支持写入剪贴板")
  }
  const png = await clipboardPng(blob)
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
}

export type DeviceGlyphProps = {
  size?: number
  className?: string
}

export function DeviceGlyph({ size = 16, className }: DeviceGlyphProps) {
  return h(
    "svg",
    {
      className,
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.7,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      style: { display: "block", flex: "none" },
    },
    h("rect", { x: 6.25, y: 2.5, width: 11.5, height: 19, rx: 2.8 }),
    h("path", { d: "M10 5.25h4" }),
    h("path", { d: "M10.75 18.6h2.5" }),
  )
}

function RefreshGlyph({ size = 14 }: { size?: number }) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      style: { display: "block", flex: "none" },
    },
    h("path", { d: "M20 7v5h-5" }),
    h("path", { d: "M4 17v-5h5" }),
    h("path", { d: "M6.4 8.4A7.5 7.5 0 0 1 19.5 12" }),
    h("path", { d: "M17.6 15.6A7.5 7.5 0 0 1 4.5 12" }),
  )
}

function SaveGlyph({ size = 14 }: { size?: number }) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      style: { display: "block", flex: "none" },
    },
    h("path", { d: "M12 3.5v11" }),
    h("path", { d: "m7.5 10.5 4.5 4.5 4.5-4.5" }),
    h("path", { d: "M5 20.5h14" }),
  )
}

function CopyGlyph({ size = 14 }: { size?: number }) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      style: { display: "block", flex: "none" },
    },
    h("rect", { x: 8.5, y: 8.5, width: 11, height: 12, rx: 2 }),
    h("path", { d: "M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" }),
  )
}

function AttachGlyph({ size = 14 }: { size?: number }) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      style: { display: "block", flex: "none" },
    },
    h("path", { d: "M9 7.5h6.7" }),
    h("path", { d: "M9 12h6.7M9 16.5h4.2" }),
    h("path", { d: "M5 3.5h14v17H5z" }),
  )
}

function StatusDot({ tone }: { tone: Tone }) {
  return h("span", {
    "aria-hidden": true,
    style: {
      background: toneColor(tone),
      borderRadius: 999,
      display: "inline-block",
      flex: "none",
      height: 7,
      width: 7,
    },
  })
}

type ActionButtonProps = {
  children?: React.ReactNode
  icon?: React.ReactNode
  ariaLabel?: string
  title?: string
  primary?: boolean
  compact?: boolean
  square?: boolean
  grow?: boolean
  disabled?: boolean
  busy?: boolean
  onClick?: () => void
}

function ActionButton(props: ActionButtonProps) {
  const { children, icon, ariaLabel, title, primary, compact, square, grow, disabled, busy, onClick } = props
  const [hover, setHover] = useState(false)
  const inactive = disabled || busy
  const background = primary
    ? hover && !inactive ? "var(--dsw-alias-button-primary-hover, #4057d4)" : BRAND
    : hover && !inactive ? BG_HOVER : BG_CONTROL
  return h(
    "button",
    {
      type: "button",
      "aria-label": ariaLabel,
      "aria-busy": busy ? true : undefined,
      title,
      disabled: inactive,
      onClick: inactive ? undefined : onClick,
      onMouseEnter: () => setHover(true),
      onMouseLeave: () => setHover(false),
      style: {
        alignItems: "center",
        background,
        border: primary ? "1px solid transparent" : `1px solid ${BORDER}`,
        borderRadius: "var(--dsw-radius-sm, 7px)",
        boxSizing: "border-box",
        color: primary ? ON_BRAND : TEXT_PRIMARY,
        cursor: inactive ? "not-allowed" : "pointer",
        display: "inline-flex",
        flex: grow ? "1 1 0" : "0 0 auto",
        font: "inherit",
        fontSize: compact ? 11.5 : 12.5,
        fontWeight: primary ? 600 : 500,
        gap: 6,
        height: compact ? 28 : 32,
        justifyContent: "center",
        lineHeight: 1,
        minWidth: 0,
        opacity: inactive ? 0.48 : 1,
        padding: square ? 0 : compact ? "0 8px" : "0 11px",
        whiteSpace: "nowrap",
        width: square ? (compact ? 28 : 32) : undefined,
      },
    },
    icon,
    children,
  )
}

function ToggleSwitch(props: {
  checked: boolean
  disabled?: boolean
  label: string
  title?: string
  onClick?: () => void
}) {
  const [hover, setHover] = useState(false)
  const disabled = props.disabled === true
  return h(
    "button",
    {
      type: "button",
      role: "switch",
      "aria-checked": props.checked,
      "aria-label": props.label,
      title: props.title,
      disabled,
      onClick: disabled ? undefined : props.onClick,
      onMouseEnter: () => setHover(true),
      onMouseLeave: () => setHover(false),
      style: {
        alignItems: "center",
        background: props.checked
          ? BRAND
          : hover && !disabled ? BG_HOVER : TRACK_OFF,
        border: `1px solid ${props.checked ? "transparent" : BORDER}`,
        borderRadius: 999,
        boxSizing: "border-box",
        cursor: disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        flex: "none",
        height: 22,
        justifyContent: props.checked ? "flex-end" : "flex-start",
        opacity: disabled ? 0.45 : 1,
        padding: 2,
        transition: "background-color .16s ease, border-color .16s ease",
        width: 38,
      },
    },
    h("span", {
      "aria-hidden": true,
      style: {
        background: "#fff",
        borderRadius: 999,
        boxShadow: "0 1px 3px rgba(0,0,0,.26)",
        display: "block",
        height: 16,
        transform: props.checked ? "translateX(1px)" : "translateX(0)",
        transition: "transform .16s ease",
        width: 16,
      },
    }),
  )
}

function assertSessionId(value: unknown): string {
  if (typeof value !== "string" || value === "") throw new Error("当前没有可用的会话")
  return value
}

export function DevicePanel(props: any) {
  const [devices, setDevices] = useState<Device[]>([])
  const [selected, setSelected] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [awake, setAwake] = useState<AwakeState | null>(null)
  const [awakeError, setAwakeError] = useState("")
  const awakeEpoch = useRef(0)
  const previewEpoch = useRef(0)
  const refreshEpoch = useRef(0)
  const busyEpoch = useRef(0)
  const previewUrl = useRef("")

  const beginBusy = (next: Exclude<Busy, null>) => {
    const token = ++busyEpoch.current
    setBusy(next)
    return token
  }

  const endBusy = (token: number) => {
    if (token === busyEpoch.current) setBusy(null)
  }

  const replacePreview = (next: Preview | null) => {
    const previousUrl = previewUrl.current
    previewUrl.current = next?.url ?? ""
    setPreview(next)
    if (previousUrl) setTimeout(() => URL.revokeObjectURL(previousUrl), 0)
  }

  const clearPreview = () => {
    previewEpoch.current += 1
    replacePreview(null)
  }

  const loadAwake = async (serial: string) => {
    if (!serial) {
      awakeEpoch.current += 1
      setAwake(null)
      setAwakeError("")
      return
    }
    const epoch = ++awakeEpoch.current
    try {
      const value = (await get(`harmony/device/awake?device=${encodeURIComponent(serial)}`)) as AwakeState
      if (epoch !== awakeEpoch.current) return
      setAwake(value)
      setAwakeError(value.error ?? "")
    } catch (value) {
      if (epoch !== awakeEpoch.current) return
      setAwake(null)
      setAwakeError(errorMessage(value))
    }
  }

  const loadPreview = async (serial: string) => {
    const epoch = ++previewEpoch.current
    const response = (await post(
      `harmony/device/preview?device=${encodeURIComponent(serial)}`,
    )) as PreviewResponse
    const { data, ...shot } = response
    const blob = previewBlob({ ...shot, data })
    if (epoch !== previewEpoch.current) return
    const url = URL.createObjectURL(blob)
    if (epoch !== previewEpoch.current) {
      URL.revokeObjectURL(url)
      return
    }
    replacePreview({ ...shot, blob, url })
  }

  const refresh = async () => {
    const epoch = ++refreshEpoch.current
    const busyToken = beginBusy("refresh")
    setError("")
    setNotice("")
    try {
      const values = (await post("harmony/device/list")) as Device[]
      if (epoch !== refreshEpoch.current) return
      setDevices(values)
      const fallback = values.find((item) => isReady(item.status)) ?? values[0]
      const next = values.find((item) => item.serial === selected)?.serial ?? fallback?.serial ?? ""
      if (next !== selected) clearPreview()
      setSelected(next)
      void loadAwake(next)
      if (!next) {
        clearPreview()
        return
      }
      const activeDevice = values.find((item) => item.serial === next)
      if (!activeDevice || !isReady(activeDevice.status)) {
        clearPreview()
        return
      }
      await loadPreview(next)
    } catch (value) {
      if (epoch === refreshEpoch.current) setError(errorMessage(value))
    } finally {
      if (epoch === refreshEpoch.current) endBusy(busyToken)
    }
  }

  const selectDevice = async (serial: string) => {
    const epoch = ++refreshEpoch.current
    setSelected(serial)
    setError("")
    setNotice("")
    setAwake(null)
    setAwakeError("")
    clearPreview()
    void loadAwake(serial)
    const device = devices.find((item) => item.serial === serial)
    if (!serial || !device || !isReady(device.status)) {
      busyEpoch.current += 1
      setBusy(null)
      return
    }
    const busyToken = beginBusy("refresh")
    try {
      await loadPreview(serial)
    } catch (value) {
      if (epoch === refreshEpoch.current) setError(errorMessage(value))
    } finally {
      if (epoch === refreshEpoch.current) endBusy(busyToken)
    }
  }

  const save = () => {
    if (!preview) return
    setError("")
    setNotice("")
    try {
      const name = screenshotFileName(preview, selected)
      downloadBlob(preview.blob, name)
      setNotice("已发起保存")
    } catch (value) {
      setError(errorMessage(value))
    }
  }

  const copy = async () => {
    if (!preview) return
    const busyToken = beginBusy("copy")
    setError("")
    setNotice("")
    try {
      await copyImage(preview.blob)
      setNotice("截图已复制到剪贴板")
    } catch (value) {
      setError(errorMessage(value))
    } finally {
      endBusy(busyToken)
    }
  }

  const attach = async () => {
    if (!preview) return
    const busyToken = beginBusy("attach")
    setError("")
    setNotice("")
    try {
      const sessionId = assertSessionId(props.sessionId)
      if (!props.inputActions?.addAttachments) throw new Error("当前 Composer 不支持附件")
      if (typeof props.attachScreenshot !== "function") throw new Error("截图附件服务不可用")
      const file = new File(
        [preview.blob],
        screenshotFileName(preview, selected),
        { type: preview.blob.type || "image/jpeg" },
      )
      const ids = await props.attachScreenshot(sessionId, file)
      if (!props.inputActions.addAttachments(ids)) throw new Error("Composer 当前不接受附件")
      setNotice("截图已附加到当前对话")
    } catch (value) {
      setError(errorMessage(value))
    } finally {
      endBusy(busyToken)
    }
  }

  const toggleAwake = async () => {
    if (!selected || !awake) return
    const epoch = ++awakeEpoch.current
    const busyToken = beginBusy("awake")
    setError("")
    setNotice("")
    setAwakeError("")
    try {
      const enabled = awake.enabled ? "false" : "true"
      const value = (await post(
        `harmony/device/awake?device=${encodeURIComponent(selected)}&enabled=${enabled}`,
      )) as AwakeState
      if (epoch !== awakeEpoch.current) return
      // A status poll started during the toggle may still resolve with the old
      // snapshot; invalidate it before committing the authoritative response.
      awakeEpoch.current += 1
      setAwake(value)
      setAwakeError(value.error ?? "")
    } catch (value) {
      if (epoch !== awakeEpoch.current) return
      setAwakeError(errorMessage(value))
    } finally {
      endBusy(busyToken)
    }
  }

  useEffect(() => {
    void refresh()
    // 面板重新挂载时扫描设备并取一帧；后续由用户主动刷新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => {
    previewEpoch.current += 1
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = ""
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(""), 2_800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!selected || !awake?.enabled) return
    let cancelled = false
    const timer = setInterval(() => {
      const epoch = awakeEpoch.current
      void get(`harmony/device/awake?device=${encodeURIComponent(selected)}`).then(
        (value: AwakeState) => {
          if (cancelled || epoch !== awakeEpoch.current) return
          setAwake(value)
          setAwakeError(value.error ?? "")
        },
        (value: unknown) => {
          if (!cancelled && epoch === awakeEpoch.current) setAwakeError(errorMessage(value))
        },
      )
    }, 15_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [selected, awake?.enabled])

  const active = devices.find((item) => item.serial === selected)
  const readyCount = devices.filter((device) => isReady(device.status)).length
  const busyRefresh = busy === "refresh"
  const summary = busyRefresh && devices.length === 0
    ? "正在扫描设备…"
    : busyRefresh
      ? "正在获取最新画面…"
      : error && devices.length === 0
        ? "扫描失败"
        : devices.length === 0
          ? "未发现设备"
          : `${readyCount} / ${devices.length} 台可用`
  const summaryTone: Tone = error && devices.length === 0
    ? "error"
    : devices.length > 0
      ? readyCount > 0 ? "success" : "warning"
      : "idle"
  const emptyTitle = busyRefresh && devices.length === 0
    ? "正在扫描设备"
    : busyRefresh
      ? "正在获取最新画面"
      : error && devices.length === 0
        ? "设备扫描失败"
        : devices.length === 0
          ? "未发现设备"
          : active && !isReady(active.status)
            ? "设备不可用"
            : "还没有画面"
  const emptyHint = busyRefresh && devices.length === 0
    ? "正在通过 HDC 和 devecocli 查找已连接设备。"
    : busyRefresh
      ? "正在从设备抓取一帧最新画面。"
      : error && devices.length === 0
        ? "请检查 HDC 配置或设备连接，然后重新刷新。"
        : devices.length === 0
          ? "连接真机或启动模拟器，然后点击右上角刷新。"
          : active && !isReady(active.status)
            ? statusHint(active.status)
            : "点击右上角刷新获取最新画面。"
  const canSave = Boolean(preview) && busy === null
  const canCopy = Boolean(preview) && busy === null
  const canAttach = Boolean(preview) && busy === null && Boolean(props.inputActions?.addAttachments)
  const canToggleAwake = Boolean(active && isReady(active.status) && awake) && busy === null
  const awakeStatusText = !active
    ? "先选择设备"
    : !isReady(active.status)
      ? "设备不可用"
      : busy === "awake"
        ? "正在更新…"
        : awakeError
          ? "开关状态不可用"
          : !awake
            ? "正在读取…"
            : awake.enabled
              ? awake.active
                ? `已生效 · 充电中${awake.capacity === undefined ? "" : ` · ${awake.capacity}%`}`
                : "已开启 · 等待接入电源"
              : awake.charging
                ? "关闭 · 当前已接入电源"
                : "关闭"
  const shotMeta = preview
    ? [
        preview.width && preview.height ? `${preview.width}×${preview.height}` : undefined,
        preview.bytes ? `${Math.max(1, Math.round(preview.bytes / 1024))} KB` : undefined,
        sourceLabel(preview.source),
      ].filter(Boolean).join(" · ")
    : ""

  return h(
    "div",
    {
      "data-harmony-device-panel": true,
      style: {
        background: "transparent",
        color: TEXT_PRIMARY,
        display: "flex",
        flexDirection: "column",
        fontFamily: "inherit",
        fontSize: 13,
        height: "100%",
        minHeight: 0,
        minWidth: 0,
        overflow: "hidden",
        position: "relative",
      },
    },
    h(
      "section",
      {
        style: {
          borderBottom: `1px solid ${BORDER}`,
          padding: "9px 12px 8px",
        },
      },
      h(
        "div",
        { style: { alignItems: "center", display: "flex", gap: 7, minWidth: 0 } },
        h(
          "span",
          {
            "aria-hidden": true,
            style: {
              color: BRAND,
              display: "inline-flex",
              flex: "none",
            },
          },
          h(DeviceGlyph, { size: 15 }),
        ),
        h("span", { style: { fontSize: 12.5, fontWeight: 600, flex: "none" } }, "设备"),
        h(StatusDot, { tone: summaryTone }),
        h(
          "span",
          {
            style: {
              color: TEXT_SECONDARY,
              flex: "1 1 auto",
              fontSize: 11.5,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            },
          },
          summary,
        ),
        h(ActionButton, {
          square: true,
          compact: true,
          ariaLabel: "刷新设备并获取最新画面",
          title: "刷新设备并获取最新画面",
          icon: h(RefreshGlyph, { size: 14 }),
          busy: busyRefresh,
          disabled: busy !== null,
          onClick: () => { void refresh() },
        }),
      ),
      h(
        "select",
        {
          "aria-label": "选择 HarmonyOS 设备",
          value: selected,
          disabled: busy !== null || devices.length === 0,
          title: active ? active.serial : "没有连接的设备",
          onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
            void selectDevice(event.target.value)
          },
          style: {
            appearance: "auto",
            background: BG_CONTROL,
            border: `1px solid ${BORDER}`,
            borderRadius: "var(--dsw-radius-sm, 7px)",
            boxSizing: "border-box",
            color: TEXT_PRIMARY,
            font: "inherit",
            fontSize: 11.5,
            height: 30,
            marginTop: 7,
            maxWidth: "100%",
            minWidth: 0,
            opacity: busy !== null || devices.length === 0 ? 0.6 : 1,
            outline: "none",
            padding: "0 8px",
            width: "100%",
          },
        },
        devices.length
          ? devices.map((device) => h("option", { key: device.serial, value: device.serial }, deviceLabel(device)))
          : h("option", { value: "" }, busyRefresh ? "正在扫描设备…" : "没有连接的设备"),
      ),
      active && !isReady(active.status)
        ? h(
            "div",
            {
              role: "status",
              style: {
                background: BG_LAYER,
                border: `1px solid ${BORDER}`,
                borderRadius: "var(--dsw-radius-sm, 7px)",
                color: TEXT_SECONDARY,
                fontSize: 11,
                lineHeight: "16px",
                marginTop: 6,
                padding: "6px 8px",
              },
            },
            statusHint(active.status),
          )
        : null,
      h(
        "div",
        {
          title: awakeError || awakeStatusText,
          style: {
            alignItems: "center",
            background: BG_LAYER,
            border: `1px solid ${BORDER}`,
            borderRadius: "var(--dsw-radius-sm, 7px)",
            display: "flex",
            gap: 8,
            marginTop: 6,
            minWidth: 0,
            padding: "4px 8px",
          },
        },
        h(
          "div",
          {
            style: {
              alignItems: "center",
              display: "flex",
              flex: "1 1 auto",
              gap: 6,
              minWidth: 0,
            },
          },
          h(
            "span",
            { style: { flex: "none", fontSize: 11.5, fontWeight: 600, lineHeight: "20px" } },
            "充电时保持亮屏",
          ),
          h(
            "span",
            {
              style: {
                color: awakeError ? ERROR : TEXT_TERTIARY,
                flex: "1 1 auto",
                fontSize: 10.5,
                lineHeight: "20px",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              },
            },
            awakeStatusText,
          ),
        ),
        h(ToggleSwitch, {
          checked: Boolean(awake?.enabled),
          disabled: !canToggleAwake,
          label: "充电时保持亮屏",
          title: awakeError || awakeStatusText,
          onClick: () => { void toggleAwake() },
        }),
      ),
    ),
    h(
      "div",
      {
        style: {
          display: "flex",
          flex: "1 1 auto",
          flexDirection: "column",
          gap: 8,
          minHeight: 0,
          padding: "10px 12px 8px",
        },
      },
      h(
        "div",
        {
          style: {
            alignItems: "center",
            background: `radial-gradient(circle at 1px 1px, rgba(127,127,127,.16) 1px, transparent 0) 0 0 / 16px 16px, ${BG_LAYER}`,
            border: `1px solid ${BORDER_STRONG}`,
            borderRadius: "var(--dsw-radius-panel, 10px)",
            boxSizing: "border-box",
            display: "flex",
            flex: "1 1 auto",
            justifyContent: "center",
            minHeight: 120,
            overflow: "hidden",
            padding: 8,
          },
        },
        preview
          ? h(
              "a",
              {
                href: preview.url,
                target: "_blank",
                rel: "noreferrer",
                title: "在新标签页查看当前画面",
                style: {
                  alignItems: "center",
                  display: "flex",
                  height: "100%",
                  justifyContent: "center",
                  maxHeight: "100%",
                  maxWidth: "100%",
                  textDecoration: "none",
                  width: "100%",
                },
              },
              h("img", {
                src: preview.url,
                alt: "HarmonyOS 设备最新画面",
                style: {
                  background: BG_CONTROL,
                  border: `1px solid ${BORDER}`,
                  borderRadius: "var(--dsw-radius-md, 8px)",
                  boxShadow: "0 8px 22px rgba(0,0,0,.13)",
                  display: "block",
                  maxHeight: "100%",
                  maxWidth: "100%",
                  objectFit: "contain",
                },
              }),
            )
          : h(
              "div",
              {
                style: {
                  alignItems: "center",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  maxWidth: 250,
                  padding: "14px 12px",
                  textAlign: "center",
                },
              },
              h(
                "span",
                {
                  "aria-hidden": true,
                  style: {
                    alignItems: "center",
                    background: BG_CONTROL,
                    border: `1px solid ${BORDER}`,
                    borderRadius: 999,
                    color: TEXT_SECONDARY,
                    display: "inline-flex",
                    height: 36,
                    justifyContent: "center",
                    marginBottom: 2,
                    width: 36,
                  },
                },
                h(DeviceGlyph, { size: 20 }),
              ),
              h("strong", { style: { fontSize: 13, fontWeight: 600 } }, emptyTitle),
              h("span", { style: { color: TEXT_SECONDARY, fontSize: 11.5, lineHeight: "18px" } }, emptyHint),
            ),
      ),
      preview
        ? h(
            "div",
            {
              title: preview.path,
              style: {
                alignItems: "center",
                color: TEXT_TERTIARY,
                display: "flex",
                fontSize: 10.5,
                gap: 8,
                justifyContent: "space-between",
                lineHeight: "15px",
                minWidth: 0,
              },
            },
            h(
              "span",
              { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
              `${clockLabel(preview.capturedAt)} 更新 · 最新画面`,
            ),
            shotMeta ? h("span", { style: { flex: "none", fontVariantNumeric: "tabular-nums" } }, shotMeta) : null,
          )
        : null,
      error
        ? h(
            "div",
            {
              role: "alert",
              style: {
                background: BG_LAYER,
                border: `1px solid ${BORDER}`,
                borderLeft: `2px solid ${ERROR}`,
                borderRadius: "var(--dsw-radius-sm, 7px)",
                color: TEXT_SECONDARY,
                fontSize: 11,
                lineHeight: "16px",
                maxHeight: 72,
                overflow: "auto",
                padding: "6px 8px",
                whiteSpace: "pre-wrap",
              },
            },
            h("span", { style: { color: ERROR, fontWeight: 600 } }, "操作失败："),
            error,
          )
        : null,
    ),
    h(
      "footer",
      {
        style: {
          borderTop: `1px solid ${BORDER}`,
          display: "flex",
          gap: 6,
          padding: "9px 12px 11px",
        },
      },
      h(
        ActionButton,
        {
          grow: true,
          icon: h(SaveGlyph, { size: 14 }),
          disabled: !canSave,
          title: !preview ? "先刷新获取设备画面" : "保存当前画面",
          onClick: save,
        },
        "保存",
      ),
      h(
        ActionButton,
        {
          grow: true,
          icon: h(CopyGlyph, { size: 14 }),
          busy: busy === "copy",
          disabled: !canCopy,
          title: !preview ? "先刷新获取设备画面" : "复制当前画面到剪贴板",
          onClick: () => { void copy() },
        },
        busy === "copy" ? "复制中…" : "复制",
      ),
      h(
        ActionButton,
        {
          grow: true,
          primary: Boolean(preview),
          icon: h(AttachGlyph, { size: 14 }),
          busy: busy === "attach",
          disabled: !canAttach,
          title: !preview ? "先刷新获取设备画面" : !props.inputActions?.addAttachments ? "当前 Composer 不支持附件" : "附加到当前对话",
          onClick: () => { void attach() },
        },
        busy === "attach" ? "附加中…" : "附加",
      ),
    ),
    notice
      ? h(
          "div",
          {
            role: "status",
            "aria-live": "polite",
            style: {
              bottom: 64,
              display: "flex",
              justifyContent: "center",
              left: 12,
              pointerEvents: "none",
              position: "absolute",
              right: 12,
              zIndex: 10,
            },
          },
          h(
            "div",
            {
              style: {
                alignItems: "center",
                background: BG_CONTROL,
                border: `1px solid ${BORDER}`,
                borderRadius: 999,
                boxShadow: "0 8px 24px rgba(0,0,0,.2)",
                color: TEXT_PRIMARY,
                display: "flex",
                fontSize: 11.5,
                gap: 7,
                lineHeight: "18px",
                maxWidth: "100%",
                overflow: "hidden",
                padding: "6px 11px",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              },
            },
            h(StatusDot, { tone: "success" }),
            notice,
          ),
        )
      : null,
  )
}

export function DeviceHeaderAction(props: { openPanel?: () => void }) {
  const [hover, setHover] = useState(false)
  return h(
    "button",
    {
      type: "button",
      "data-harmony-device-opener": true,
      "aria-label": "打开 HarmonyOS 设备面板",
      title: "打开 HarmonyOS 设备面板",
      onClick: props.openPanel,
      onMouseEnter: () => setHover(true),
      onMouseLeave: () => setHover(false),
      style: {
        alignItems: "center",
        background: hover ? BG_HOVER : "transparent",
        border: "none",
        borderRadius: "var(--dsw-radius-xs, 6px)",
        color: TEXT_SECONDARY,
        cursor: "pointer",
        display: "inline-flex",
        flex: "none",
        font: "inherit",
        fontSize: 12,
        gap: 5,
        height: 24,
        lineHeight: "24px",
        padding: "0 6px",
        whiteSpace: "nowrap",
      },
    },
    h(DeviceGlyph, { size: 14 }),
    h("span", null, "设备"),
  )
}

export function DevicePanelTitle(props: any) {
  const tab = props.useTabInfo().tab
  return h(
    React.Fragment,
    null,
    h(DeviceGlyph, { size: 14 }),
    h("span", { style: { marginLeft: 5 } }, tab?.title ?? "HarmonyOS 设备"),
  )
}
