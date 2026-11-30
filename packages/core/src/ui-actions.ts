import { HarmonyError } from "./errors.js"
import {
  hdcUiClick,
  hdcUiInput,
  hdcUiLayout,
  hdcUiText,
  type HdcDeviceInput,
} from "./hdc.js"
import {
  findUiNodes,
  waitForUiMatches,
  type UiBounds,
  type UiFlatNode,
} from "./ui-selector.js"

export interface UiTargetInput extends HdcDeviceInput {
  x?: number
  y?: number
  selector?: string
  id?: string
  window?: string
}

export interface UiFindInput extends HdcDeviceInput {
  selector: string
  all?: boolean
  window?: string
  timeoutMs?: number
  intervalMs?: number
  includeUnfocused?: boolean
}

export interface UiFindResult {
  selector: string
  nodes: UiNodeSummary[]
  elapsedMs: number
}

export interface UiWaitInput extends HdcDeviceInput {
  selector?: string
  timeoutMs?: number
  intervalMs?: number
  disappear?: boolean
  window?: string
  includeUnfocused?: boolean
}

export interface UiWaitResult {
  selector?: string
  disappeared: boolean
  waitedMs: number
  nodes: UiNodeSummary[]
}

export interface UiNodeSummary {
  text: string
  description: string
  id: string
  accessibilityId: string
  key: string
  type: string
  bounds: string
  boundsRect?: UiBounds
  centerX?: number
  centerY?: number
  windowId?: string
  depth: number
  path: string
  clickable: boolean
  longClickable: boolean
  scrollable: boolean
  enabled: boolean
  focused: boolean
  checked: boolean
  selected: boolean
  visible: boolean
}

export interface UiClickResult {
  selector?: string
  id?: string
  x: number
  y: number
  output: string
  node?: UiNodeSummary
}

export interface UiTextResult {
  selector?: string
  id?: string
  x?: number
  y?: number
  output: string
  node?: UiNodeSummary
}

export interface UiLongClickResult extends UiClickResult {
  durationMs: number
  warning?: string
}

export interface UiPathInput extends HdcDeviceInput {
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  start?: string
  end?: string
  speed?: number
  window?: string
}

export interface UiPathResult {
  start: { x: number; y: number; selector?: string }
  end: { x: number; y: number; selector?: string }
  speed?: number
  output: string
}

export interface UiDirFlingInput extends HdcDeviceInput {
  direction: "up" | "down" | "left" | "right"
  speed?: number
}

export interface UiPressKeyInput extends HdcDeviceInput {
  keys: string[]
}

const MAX_WAIT_MS = 360_000
const DEFAULT_FIND_TIMEOUT_MS = 3_000
const DEFAULT_POLL_MS = 300

function validateWaitMs(value: number | undefined, name = "timeoutMs"): number {
  const result = value ?? 0
  if (!Number.isInteger(result) || result < 0 || result > MAX_WAIT_MS) {
    throw new HarmonyError("INVALID_ARGUMENT", `${name} 必须是 0..${MAX_WAIT_MS} 的整数`)
  }
  return result
}

function validateInterval(value: number | undefined): number {
  const result = value ?? DEFAULT_POLL_MS
  if (!Number.isInteger(result) || result <= 0 || result > 60_000) {
    throw new HarmonyError("INVALID_ARGUMENT", "intervalMs 必须是 1..60000 的整数")
  }
  return result
}

function validateCoordinate(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new HarmonyError("INVALID_ARGUMENT", `${name} 必须是非负整数`)
  }
}

function nodeSummary(node: UiFlatNode): UiNodeSummary {
  const boolean = (name: string): boolean => {
    const value = node.attributes[name]
    return value === true || value === "true" || value === 1 || value === "1"
  }
  return {
    text: node.text,
    description: node.description,
    id: node.id,
    accessibilityId: node.accessibilityId,
    key: node.key,
    type: node.type,
    bounds: node.bounds,
    ...(node.boundsRect ? { boundsRect: node.boundsRect } : {}),
    ...(node.centerX === undefined ? {} : { centerX: Math.round(node.centerX) }),
    ...(node.centerY === undefined ? {} : { centerY: Math.round(node.centerY) }),
    ...(node.windowId === undefined ? {} : { windowId: node.windowId }),
    depth: node.depth,
    path: node.path,
    clickable: boolean("clickable"),
    longClickable: boolean("longClickable"),
    scrollable: boolean("scrollable"),
    enabled: boolean("enabled"),
    focused: boolean("focused"),
    checked: boolean("checked"),
    selected: boolean("selected"),
    visible: boolean("visible"),
  }
}

function targetSelector(id: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(id)
    ? `id=${id}`
    : `id="${id.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

function hasCoordinatePair(input: UiTargetInput): boolean {
  return input.x !== undefined || input.y !== undefined
}

function validateTargetMode(input: UiTargetInput): void {
  const pair = hasCoordinatePair(input)
  if (pair && (input.x === undefined || input.y === undefined)) {
    throw new HarmonyError("INVALID_ARGUMENT", "x 和 y 必须同时提供")
  }
  if (pair && (input.selector || input.id)) {
    throw new HarmonyError("INVALID_ARGUMENT", "坐标、selector 和 id 只能选择一种目标")
  }
  if (input.selector && input.id) {
    throw new HarmonyError("INVALID_ARGUMENT", "selector 和 id 只能选择一个")
  }
  if (pair && input.window) {
    throw new HarmonyError("INVALID_ARGUMENT", "坐标模式不接受 window")
  }
}

function selectorForTarget(input: UiTargetInput): string | undefined {
  validateTargetMode(input)
  return input.selector ?? (input.id ? targetSelector(input.id) : undefined)
}

async function resolveTarget(
  input: UiTargetInput,
  layout?: unknown,
): Promise<{ x: number; y: number; selector?: string; id?: string; node?: UiFlatNode }> {
  const selector = selectorForTarget(input)
  if (!selector) {
    const x = input.x
    const y = input.y
    if (x === undefined || y === undefined) {
      throw new HarmonyError("INVALID_ARGUMENT", "需要坐标、selector 或 id")
    }
    validateCoordinate(x, "x")
    validateCoordinate(y, "y")
    return { x, y }
  }

  const currentLayout = layout ?? (await hdcUiLayout(input))
  const matches = findUiNodes(currentLayout, selector, {
    window: input.window,
    includeUnfocused: false,
  })
  if (!matches.length) {
    throw new HarmonyError("UI_NODE_NOT_FOUND", `没有找到 UI 节点：${selector}`, {
      selector,
      window: input.window,
    })
  }
  const node = matches[0]
  if (node.centerX === undefined || node.centerY === undefined) {
    throw new HarmonyError("UI_NODE_NOT_FOUND", `UI 节点没有可点击的 bounds：${selector}`, {
      selector,
      node: nodeSummary(node),
    })
  }
  return {
    x: Math.round(node.centerX),
    y: Math.round(node.centerY),
    selector,
    ...(input.id ? { id: input.id } : {}),
    node,
  }
}

async function resolvePathPoint(
  layout: unknown,
  input: UiPathInput,
  selector: string,
  role: "start" | "end",
): Promise<{ x: number; y: number; selector: string }> {
  const matches = findUiNodes(layout, selector, {
    window: input.window,
    includeUnfocused: false,
  })
  if (!matches.length) {
    throw new HarmonyError("UI_NODE_NOT_FOUND", `没有找到 ${role} UI 节点：${selector}`, { selector })
  }
  const node = matches[0]
  if (node.centerX === undefined || node.centerY === undefined) {
    throw new HarmonyError("UI_NODE_NOT_FOUND", `${role} UI 节点没有可用 bounds：${selector}`, {
      selector,
      node: nodeSummary(node),
    })
  }
  return { x: Math.round(node.centerX), y: Math.round(node.centerY), selector }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new HarmonyError("CANCELLED", "UI 等待已取消"))
      return
    }
    const timer = setTimeout(finish, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      reject(new HarmonyError("CANCELLED", "UI 等待已取消"))
    }
    function finish(): void {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export async function uiFind(input: UiFindInput): Promise<UiFindResult> {
  if (!input.selector?.trim()) throw new HarmonyError("INVALID_ARGUMENT", "selector 不能为空")
  const timeoutMs = validateWaitMs(input.timeoutMs ?? DEFAULT_FIND_TIMEOUT_MS)
  const intervalMs = validateInterval(input.intervalMs)
  const startedAt = Date.now()
  const matches = await waitForUiMatches(
    (signal) => hdcUiLayout({ ...input, signal }),
    input.selector,
    {
      all: input.all,
      window: input.window,
      includeUnfocused: input.includeUnfocused,
      timeoutMs,
      intervalMs,
      signal: input.signal,
    },
  )
  return {
    selector: input.selector,
    nodes: matches.map(nodeSummary),
    elapsedMs: Date.now() - startedAt,
  }
}

export async function uiWait(input: UiWaitInput): Promise<UiWaitResult> {
  const timeoutMs = validateWaitMs(input.timeoutMs ?? (input.selector ? DEFAULT_FIND_TIMEOUT_MS : 1_000))
  const intervalMs = validateInterval(input.intervalMs)
  const startedAt = Date.now()
  if (!input.selector) {
    await sleep(timeoutMs, input.signal)
    return { disappeared: false, waitedMs: Date.now() - startedAt, nodes: [] }
  }
  const matches = await waitForUiMatches(
    (signal) => hdcUiLayout({ ...input, signal }),
    input.selector,
    {
      disappear: input.disappear,
      window: input.window,
      includeUnfocused: input.includeUnfocused,
      timeoutMs,
      intervalMs,
      signal: input.signal,
    },
  )
  return {
    selector: input.selector,
    disappeared: input.disappear === true,
    waitedMs: Date.now() - startedAt,
    nodes: matches.map(nodeSummary),
  }
}

export async function uiClick(input: UiTargetInput): Promise<UiClickResult> {
  const target = await resolveTarget(input)
  const result = await hdcUiClick({
    ...input,
    x: target.x,
    y: target.y,
  })
  return {
    ...(target.selector ? { selector: target.selector } : {}),
    ...(target.id ? { id: target.id } : {}),
    x: target.x,
    y: target.y,
    output: result.output,
    ...(target.node ? { node: nodeSummary(target.node) } : {}),
  }
}

export async function uiText(input: UiTargetInput & { text: string }): Promise<UiTextResult> {
  if (!input.text) throw new HarmonyError("INVALID_ARGUMENT", "text 不能为空")
  const selector = selectorForTarget(input)
  if (!selector) {
    if (input.x === undefined && input.y === undefined) {
      const result = await hdcUiText({ ...input, text: input.text })
      return { output: result.output }
    }
  }
  const target = await resolveTarget(input)
  const result = await hdcUiText({
    ...input,
    text: input.text,
    x: target.x,
    y: target.y,
  })
  return {
    ...(target.selector ? { selector: target.selector } : {}),
    ...(target.id ? { id: target.id } : {}),
    x: target.x,
    y: target.y,
    output: result.output,
    ...(target.node ? { node: nodeSummary(target.node) } : {}),
  }
}

export async function uiDoubleClick(input: UiTargetInput): Promise<UiClickResult> {
  const target = await resolveTarget(input)
  const result = await hdcUiInput({
    ...input,
    args: ["doubleClick", String(target.x), String(target.y)],
  })
  return {
    ...(target.selector ? { selector: target.selector } : {}),
    ...(target.id ? { id: target.id } : {}),
    x: target.x,
    y: target.y,
    output: result.output,
    ...(target.node ? { node: nodeSummary(target.node) } : {}),
  }
}

export async function uiLongClick(input: UiTargetInput & { durationMs?: number }): Promise<UiLongClickResult> {
  const durationMs = input.durationMs ?? 1_000
  if (!Number.isInteger(durationMs) || durationMs < 500 || durationMs > 60_000) {
    throw new HarmonyError("INVALID_ARGUMENT", "durationMs 必须是 500..60000 的整数")
  }
  const target = await resolveTarget(input)
  const result = await hdcUiInput({
    ...input,
    args: ["longClick", String(target.x), String(target.y)],
  })
  return {
    ...(target.selector ? { selector: target.selector } : {}),
    ...(target.id ? { id: target.id } : {}),
    x: target.x,
    y: target.y,
    output: result.output,
    durationMs,
    ...(target.node ? { node: nodeSummary(target.node) } : {}),
    warning: "HDC longClick 使用系统默认长按时长；指定 durationMs 时建议使用 devecocli 回退。",
  }
}

async function resolvePath(input: UiPathInput): Promise<{
  start: { x: number; y: number; selector?: string }
  end: { x: number; y: number; selector?: string }
}> {
  if (input.start || input.end) {
    if (!input.start || !input.end) throw new HarmonyError("INVALID_ARGUMENT", "start 和 end 必须同时提供")
    if (input.x1 !== undefined || input.y1 !== undefined || input.x2 !== undefined || input.y2 !== undefined) {
      throw new HarmonyError("INVALID_ARGUMENT", "selector 路径与坐标路径不能混用")
    }
    const layout = await hdcUiLayout(input)
    return {
      start: await resolvePathPoint(layout, input, input.start, "start"),
      end: await resolvePathPoint(layout, input, input.end, "end"),
    }
  }
  if (input.x1 === undefined || input.y1 === undefined || input.x2 === undefined || input.y2 === undefined) {
    throw new HarmonyError("INVALID_ARGUMENT", "需要 x1/y1/x2/y2，或同时提供 start/end selector")
  }
  validateCoordinate(input.x1, "x1")
  validateCoordinate(input.y1, "y1")
  validateCoordinate(input.x2, "x2")
  validateCoordinate(input.y2, "y2")
  return { start: { x: input.x1, y: input.y1 }, end: { x: input.x2, y: input.y2 } }
}

function validateSpeed(value: number | undefined): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isInteger(value) || value < 200 || value > 40_000) {
    throw new HarmonyError("INVALID_ARGUMENT", "speed 必须是 200..40000 的整数")
  }
  return value
}

async function runPath(command: "swipe" | "drag" | "fling", input: UiPathInput): Promise<UiPathResult> {
  const path = await resolvePath(input)
  const speed = validateSpeed(input.speed)
  const args = [
    command,
    String(path.start.x),
    String(path.start.y),
    String(path.end.x),
    String(path.end.y),
    ...(speed === undefined ? [] : [String(speed)]),
  ]
  const result = await hdcUiInput({ ...input, args })
  return {
    start: path.start,
    end: path.end,
    ...(speed === undefined ? {} : { speed }),
    output: result.output,
  }
}

export async function uiSwipe(input: UiPathInput): Promise<UiPathResult> {
  return await runPath("swipe", input)
}

export async function uiDrag(input: UiPathInput): Promise<UiPathResult> {
  return await runPath("drag", input)
}

export async function uiFling(input: UiPathInput): Promise<UiPathResult> {
  return await runPath("fling", input)
}

export async function uiDirFling(input: UiDirFlingInput): Promise<{ direction: string; output: string }> {
  const directions = { left: "0", right: "1", up: "2", down: "3" } as const
  const direction = directions[input.direction]
  if (!direction) throw new HarmonyError("INVALID_ARGUMENT", "direction 必须是 up、down、left 或 right")
  const speed = validateSpeed(input.speed)
  const result = await hdcUiInput({
    ...input,
    args: ["dircFling", direction, ...(speed === undefined ? [] : [String(speed)])],
  })
  return { direction: input.direction, output: result.output }
}

const KEY_ALIASES: Record<string, string> = {
  back: "Back",
  home: "Home",
  power: "Power",
  enter: "Enter",
  escape: "Escape",
  tab: "Tab",
  delete: "Delete",
  space: "Space",
  volume_up: "VolumeUp",
  volume_down: "VolumeDown",
}

export async function uiPressKey(input: UiPressKeyInput): Promise<{ keys: string[]; output: string }> {
  if (!Array.isArray(input.keys) || input.keys.length === 0 || input.keys.length > 3) {
    throw new HarmonyError("INVALID_ARGUMENT", "keys 需要 1..3 个按键")
  }
  const keys = input.keys.map((key) => {
    if (!/^[A-Za-z0-9_]+$/.test(key)) {
      throw new HarmonyError("INVALID_ARGUMENT", `按键格式无效：${key}`)
    }
    return KEY_ALIASES[key.toLowerCase()] ?? key
  })
  const result = await hdcUiInput({ ...input, args: ["keyEvent", ...keys] })
  return { keys, output: result.output }
}
