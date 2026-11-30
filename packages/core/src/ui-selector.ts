import { HarmonyError, type HarmonyErrorCode } from "./errors.js"
import { asRecord } from "./json.js"

export type UiSelectorOperator = "=" | "*=" | "^=" | "$=" | "/="

export interface UiSelectorTerm {
  key: string
  property: string
  operator: UiSelectorOperator
  value: string
  regex?: RegExp
}

export interface UiSelector {
  raw: string
  terms: UiSelectorTerm[]
  index?: number
}

export interface UiBounds {
  x: number
  y: number
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
  centerX: number
  centerY: number
}

export interface UiPoint {
  x: number
  y: number
}

export interface UiFlatNode {
  attributes: Record<string, unknown>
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
  parent?: UiFlatNode
  isWindowScene: boolean
  isFocusedWindow: boolean
}

export interface FlattenUiOptions {
  includeInvisible?: boolean
}

export interface FindUiNodesOptions extends FlattenUiOptions {
  all?: boolean
  index?: number
  window?: string | number
  includeUnfocused?: boolean
}

export interface WaitForUiMatchesOptions extends FindUiNodesOptions {
  timeoutMs?: number
  intervalMs?: number
  disappear?: boolean
  signal?: AbortSignal
}

export type UiLayoutReader = (signal?: AbortSignal) => unknown | Promise<unknown>

const BOOLEAN_PROPERTIES = new Set([
  "checkable",
  "checked",
  "clickable",
  "enabled",
  "focusable",
  "focused",
  "longClickable",
  "scrollable",
  "selected",
  "visible",
])

const OPERATORS: readonly UiSelectorOperator[] = ["*=", "^=", "$=", "/=", "="]
const SELECTOR_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const BOUNDS_VALUE =
  /^\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]\s*$/
const REGEX_FLAGS = /^[dgimsuvy]*$/
const UI_NODE_NOT_FOUND = "UI_NODE_NOT_FOUND" as HarmonyErrorCode

function selectorError(raw: string, message: string): never {
  throw new HarmonyError("INVALID_ARGUMENT", `无效的 UI selector "${raw}"：${message}`, { selector: raw })
}

function canonicalProperty(key: string): string {
  return key === "desc" ? "description" : key
}

function splitExpressions(raw: string): string[] {
  const expressions: string[] = []
  let start = 0
  let quote: "\"" | "'" | undefined
  let escaped = false

  for (let index = 0; index < raw.length; index += 1) {
    const character = raw[index]
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (character === "\\") {
        escaped = true
      } else if (character === quote) {
        quote = undefined
      }
      continue
    }
    if (character === "\"" || character === "'") {
      quote = character
      continue
    }
    if (character === ",") {
      expressions.push(raw.slice(start, index))
      start = index + 1
    }
  }

  if (quote) selectorError(raw, "引号没有闭合")
  expressions.push(raw.slice(start))
  return expressions
}

function extractTrailingIndex(raw: string, expressions: string[]): number | undefined {
  const lastIndex = expressions.length - 1
  const last = expressions[lastIndex]
  const match = /\s*\[([^[\]]*)\]\s*$/.exec(last)
  if (!match) return undefined

  const token = match[1].trim()
  let index: number
  if (token === "last" || token === "-1") {
    index = -1
  } else if (/^-?\d+$/.test(token)) {
    index = Number(token)
    if (!Number.isSafeInteger(index)) selectorError(raw, `索引超出范围：${token}`)
  } else {
    selectorError(raw, `无效索引：[${token}]`)
  }

  expressions[lastIndex] = last.slice(0, match.index).trim()
  return index
}

function findOperator(expression: string): { index: number; operator: UiSelectorOperator } | undefined {
  for (let index = 0; index < expression.length; index += 1) {
    for (const operator of OPERATORS) {
      if (expression.startsWith(operator, index)) return { index, operator }
    }
  }
  return undefined
}

function decodeQuotedPrefix(raw: string, text: string): { value: string; rest: string } {
  const quote = text[0]
  let result = ""

  for (let index = 1; index < text.length; index += 1) {
    const character = text[index]
    if (character === "\\") {
      if (index + 1 >= text.length) selectorError(raw, "引号值末尾存在未完成的转义")
      const next = text[index + 1]
      index += 1
      if (next === "n") result += "\n"
      else if (next === "r") result += "\r"
      else if (next === "t") result += "\t"
      else if (next === "\\" || next === "\"" || next === "'") result += next
      else result += `\\${next}`
      continue
    }
    if (character === quote) {
      return { value: result, rest: text.slice(index + 1) }
    }
    result += character
  }

  selectorError(raw, "引号值没有闭合")
}

function decodeQuotedValue(raw: string, text: string): string {
  const decoded = decodeQuotedPrefix(raw, text)
  if (decoded.rest.trim()) selectorError(raw, "引号值后存在多余内容")
  return decoded.value
}

function decodeValue(raw: string, text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ""
  if (trimmed[0] === "\"" || trimmed[0] === "'") return decodeQuotedValue(raw, trimmed)
  return trimmed
}

function decodeRegexValue(raw: string, text: string): string {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== "\"" && trimmed[0] !== "'")) return decodeValue(raw, trimmed)

  const decoded = decodeQuotedPrefix(raw, trimmed)
  const suffix = decoded.rest.trim()
  if (!suffix) return decoded.value
  if (suffix.startsWith("/")) return `${decoded.value}${suffix}`
  if (/^[A-Za-z]+$/.test(suffix)) return `${decoded.value}/${suffix}`
  selectorError(raw, "引号值后存在多余内容")
}

function compileRegex(raw: string, source: string): RegExp {
  let pattern = source
  let flags = ""
  const literal = /^\/([\s\S]+)\/([A-Za-z]*)$/.exec(source)

  if (literal) {
    pattern = literal[1]
    flags = literal[2]
  } else {
    const withFlags = /^([\s\S]+)\/([A-Za-z]*)$/.exec(source)
    if (withFlags) {
      pattern = withFlags[1]
      flags = withFlags[2]
    }
  }

  if (!REGEX_FLAGS.test(flags)) selectorError(raw, `无效的 regex flags：${flags}`)
  try {
    return new RegExp(pattern, flags)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    selectorError(raw, `无效的 regex：${detail}`)
  }
}

export function parseUiSelector(raw: string): UiSelector {
  if (typeof raw !== "string" || !raw.trim()) {
    selectorError(String(raw), "selector 不能为空")
  }

  const trimmed = raw.trim()
  const expressions = splitExpressions(trimmed)
  const index = extractTrailingIndex(trimmed, expressions)
  const terms: UiSelectorTerm[] = []
  const seen = new Set<string>()

  for (const expression of expressions) {
    if (!expression.trim()) {
      if (index !== undefined && expressions.length === 1) continue
      selectorError(trimmed, "selector 片段不能为空")
    }

    const operator = findOperator(expression)
    if (!operator) selectorError(trimmed, `无法识别表达式：${expression.trim()}`)

    const key = expression.slice(0, operator.index).trim()
    if (!key) selectorError(trimmed, "属性名不能为空")
    if (!SELECTOR_KEY.test(key)) selectorError(trimmed, `无效的属性名：${key}`)

    const property = canonicalProperty(key)
    if (seen.has(property)) selectorError(trimmed, `重复的属性：${property}`)
    seen.add(property)

    const valueText = expression.slice(operator.index + operator.operator.length)
    const value =
      operator.operator === "/="
        ? decodeRegexValue(trimmed, valueText)
        : decodeValue(trimmed, valueText)
    const term: UiSelectorTerm = {
      key,
      property,
      operator: operator.operator,
      value,
    }
    if (operator.operator === "/=") term.regex = compileRegex(trimmed, value)
    terms.push(term)
  }

  return { raw: trimmed, terms, index }
}

export function parseUiBounds(value: unknown): UiBounds | undefined {
  if (typeof value !== "string") return undefined
  const match = BOUNDS_VALUE.exec(value)
  if (!match) return undefined

  const left = Number(match[1])
  const top = Number(match[2])
  const right = Number(match[3])
  const bottom = Number(match[4])
  if (![left, top, right, bottom].every(Number.isFinite)) return undefined

  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
  }
}

export function uiBoundsCenter(bounds: UiBounds): UiPoint {
  return { x: bounds.centerX, y: bounds.centerY }
}

function attributeText(attributes: Record<string, unknown>, key: string): string | undefined {
  const value = attributes[key]
  if (value === undefined || value === null) return undefined
  return typeof value === "string" ? value : String(value)
}

function normalizedBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value
  if (typeof value === "number") {
    if (value === 1) return true
    if (value === 0) return false
  }
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === "true" || normalized === "1") return true
  if (normalized === "false" || normalized === "0") return false
  return undefined
}

function pathFor(parentPath: string | undefined, childIndex: number): string {
  return parentPath === undefined ? String(childIndex) : `${parentPath}/${childIndex}`
}

export function flattenUiNodes(layout: unknown, options: FlattenUiOptions = {}): UiFlatNode[] {
  const root = asRecord(layout)
  if (!root) throw new HarmonyError("INVALID_ARGUMENT", "UI 布局必须是对象")

  const nodes: UiFlatNode[] = []
  const includeInvisible = options.includeInvisible === true

  const visit = (
    value: unknown,
    depth: number,
    path: string,
    parent: UiFlatNode | undefined,
    inheritedWindowId: string | undefined,
  ): void => {
    const record = asRecord(value)
    if (!record) return
    const attributes = asRecord(record.attributes) ?? {}
    const visible = normalizedBoolean(attributes.visible)
    if (!includeInvisible && visible === false) return

    const ownWindowId = attributeText(attributes, "hostWindowId")
    const windowId = ownWindowId ? ownWindowId : inheritedWindowId
    const type = attributeText(attributes, "type") ?? ""
    const bounds = attributeText(attributes, "bounds") ?? ""
    const boundsRect = parseUiBounds(bounds)
    const isWindowScene = type === "WindowScene"
    const node: UiFlatNode = {
      attributes: { ...attributes },
      text: attributeText(attributes, "text") ?? "",
      description:
        attributeText(attributes, "description") ?? attributeText(attributes, "desc") ?? "",
      id: attributeText(attributes, "id") ?? "",
      accessibilityId: attributeText(attributes, "accessibilityId") ?? "",
      key: attributeText(attributes, "key") ?? "",
      type,
      bounds,
      boundsRect,
      centerX: boundsRect?.centerX,
      centerY: boundsRect?.centerY,
      windowId,
      depth,
      path,
      isWindowScene,
      isFocusedWindow: isWindowScene && normalizedBoolean(attributes.focused) === true,
    }
    if (parent) {
      // 父引用不可枚举，避免把扁平节点序列化为 JSON 时出现循环引用。
      Object.defineProperty(node, "parent", { value: parent, enumerable: false })
    }
    nodes.push(node)

    const children = Array.isArray(record.children) ? record.children : []
    for (let childIndex = 0; childIndex < children.length; childIndex += 1) {
      visit(children[childIndex], depth + 1, pathFor(path, childIndex), node, windowId)
    }
  }

  visit(root, 0, "0", undefined, undefined)
  return nodes
}

function nodeProperty(node: UiFlatNode, property: string): string | undefined {
  const attributes = node.attributes
  if (property === "id") {
    const id = attributeText(attributes, "id") ?? node.id
    if (id) return id
    return attributeText(attributes, "accessibilityId") ?? node.accessibilityId
  }
  if (property === "description") {
    const description = attributeText(attributes, "description")
    if (description !== undefined) return description
    const shortDescription = attributeText(attributes, "desc")
    if (shortDescription !== undefined) return shortDescription
    return node.description || undefined
  }
  if (property === "text") return attributeText(attributes, "text") ?? (node.text || undefined)
  if (property === "key") return attributeText(attributes, "key") ?? (node.key || undefined)
  if (property === "type") return attributeText(attributes, "type") ?? (node.type || undefined)
  if (property === "bounds") return attributeText(attributes, "bounds") ?? (node.bounds || undefined)
  if (property === "windowId") return node.windowId ?? attributeText(attributes, "hostWindowId")
  return attributeText(attributes, property)
}

function comparisonValue(value: string, property: string): string {
  if (!BOOLEAN_PROPERTIES.has(property)) return value
  const boolean = normalizedBoolean(value)
  if (boolean === undefined) return value
  return boolean ? "true" : "false"
}

function termMatches(value: string, term: UiSelectorTerm): boolean {
  const actual = comparisonValue(value, term.property)
  const expected = comparisonValue(term.value, term.property)
  if (term.operator === "=") return actual === expected
  if (term.operator === "*=") return actual.includes(expected)
  if (term.operator === "^=") return actual.startsWith(expected)
  if (term.operator === "$=") return actual.endsWith(expected)
  const regex = term.regex
  if (!regex) return false
  regex.lastIndex = 0
  return regex.test(actual)
}

export function matchUiSelector(node: UiFlatNode, selector: UiSelector | string): boolean {
  const parsed = typeof selector === "string" ? parseUiSelector(selector) : selector
  return parsed.terms.every((term) => {
    const value = nodeProperty(node, term.property)
    return value !== undefined && termMatches(value, term)
  })
}

function explicitWindowFocus(nodes: readonly UiFlatNode[]): Map<string, boolean> {
  const result = new Map<string, boolean>()
  for (const node of nodes) {
    if (!node.isWindowScene || !node.windowId) continue
    const focused = normalizedBoolean(node.attributes.focused)
    if (focused !== undefined) result.set(node.windowId, focused)
  }
  return result
}

function compareIndex(raw: string, index: number): never {
  throw new HarmonyError("INVALID_ARGUMENT", `无效的 UI selector "${raw}"：索引必须是整数`, {
    selector: raw,
    index,
  })
}

export function findUiNodes(
  layout: unknown,
  selector: UiSelector | string,
  options: FindUiNodesOptions = {},
): UiFlatNode[] {
  const parsed = typeof selector === "string" ? parseUiSelector(selector) : selector
  const nodes = flattenUiNodes(layout, options)
  const focusedWindows = new Set(
    nodes.filter((node) => node.isWindowScene && node.isFocusedWindow && node.windowId).map((node) => node.windowId as string),
  )
  const windowFocus = explicitWindowFocus(nodes)
  const requestedWindow = options.window === undefined ? undefined : String(options.window)
  const includeUnfocused = options.includeUnfocused === true
  const order = new Map(nodes.map((node, index) => [node, index]))

  const matches = nodes.filter((node) => {
    if (requestedWindow !== undefined) {
      if (node.windowId !== requestedWindow) return false
    } else if (!includeUnfocused) {
      if (focusedWindows.size > 0) {
        if (!node.windowId || !focusedWindows.has(node.windowId)) return false
      } else if (
        node.windowId !== undefined &&
        windowFocus.get(node.windowId) === false
      ) {
        return false
      }
    }
    return matchUiSelector(node, parsed)
  })

  const seen = new Set<string>()
  const unique = matches.filter((node) => {
    const identity = `${node.windowId ?? ""}\u0000${node.path}`
    if (seen.has(identity)) return false
    seen.add(identity)
    return true
  })
  unique.sort((left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0))

  if (options.all) return unique

  const index = options.index ?? parsed.index ?? 0
  if (!Number.isSafeInteger(index)) compareIndex(parsed.raw, index)
  const resolved = index < 0 ? unique.length + index : index
  return resolved >= 0 && resolved < unique.length ? [unique[resolved]] : []
}

function abortError(parsed: UiSelector, signal: AbortSignal): HarmonyError {
  return new HarmonyError("CANCELLED", `UI selector 等待已取消：${parsed.raw}`, {
    selector: parsed.raw,
    reason: signal.reason,
  })
}

function throwIfAborted(signal: AbortSignal | undefined, parsed: UiSelector): void {
  if (signal?.aborted) throw abortError(parsed, signal)
}

function sleep(ms: number, signal: AbortSignal | undefined, parsed: UiSelector): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(parsed, signal))
      return
    }

    const timer = setTimeout(finish, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      reject(abortError(parsed, signal as AbortSignal))
    }

    function finish(): void {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }

    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export async function waitForUiMatches(
  readLayout: UiLayoutReader,
  selector: UiSelector | string,
  options: WaitForUiMatchesOptions = {},
): Promise<UiFlatNode[]> {
  const parsed = typeof selector === "string" ? parseUiSelector(selector) : selector
  const timeoutMs = options.timeoutMs ?? 3000
  const intervalMs = options.intervalMs ?? 300
  const disappear = options.disappear === true
  const signal = options.signal

  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new HarmonyError("INVALID_ARGUMENT", "timeoutMs 必须是非负数", { timeoutMs })
  }
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new HarmonyError("INVALID_ARGUMENT", "intervalMs 必须是正数", { intervalMs })
  }

  const startedAt = Date.now()
  let lastMatches: UiFlatNode[] = []

  for (;;) {
    throwIfAborted(signal, parsed)
    const layout = await readLayout(signal)
    throwIfAborted(signal, parsed)

    lastMatches = findUiNodes(layout, parsed, options)
    if (disappear ? lastMatches.length === 0 : lastMatches.length > 0) return lastMatches

    const remaining = timeoutMs - (Date.now() - startedAt)
    if (remaining <= 0) break
    await sleep(Math.min(intervalMs, remaining), signal, parsed)
  }

  const action = disappear ? "消失" : "出现"
  throw new HarmonyError(
    UI_NODE_NOT_FOUND,
    `等待 UI 节点${action}超时：selector="${parsed.raw}"，timeoutMs=${timeoutMs}，intervalMs=${intervalMs}`,
    {
      selector: parsed.raw,
      timeoutMs,
      intervalMs,
      disappear,
      matches: lastMatches,
    },
  )
}
