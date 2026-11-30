import { describe, expect, it } from "vitest"
import { HarmonyError } from "../src/errors.js"
import {
  findUiNodes,
  flattenUiNodes,
  matchUiSelector,
  parseUiBounds,
  parseUiSelector,
  uiBoundsCenter,
  waitForUiMatches,
} from "../src/ui-selector.js"

interface FakeAttributeValue {
  [key: string]: unknown
}

interface FakeNode {
  attributes: FakeAttributeValue
  children: FakeNode[]
}

function node(attributes: FakeAttributeValue, children: FakeNode[] = []): FakeNode {
  return { attributes, children }
}

function layout(): FakeNode {
  return node(
    {
      bounds: "[0,0][1080,2400]",
      type: "root",
      hostWindowId: "",
    },
    [
      node(
        {
          accessibilityId: "11",
          bounds: "[0,100][1080,2400]",
          focused: "true",
          hostWindowId: "11",
          id: "session11",
          type: "WindowScene",
          visible: "true",
        },
        [
          node(
            {
              accessibilityId: "20",
              bounds: "[20,200][500,280]",
              clickable: "true",
              desc: "Weather, today",
              hostWindowId: "11",
              id: "forecast-card",
              type: "Button",
              visible: "true",
            },
            [
              node({
                accessibilityId: "clock-access",
                bounds: "[40,220][220,260]",
                text: "10:30",
                type: "Text",
                visible: "true",
              }),
              node({
                bounds: "[20,200][500,280]",
                text: "hidden",
                type: "Text",
                visible: "false",
              }),
            ],
          ),
          node(
            {
              accessibilityId: "30",
              bounds: "[20,400][500,480]",
              hostWindowId: "11",
              id: "",
              text: "",
              type: "Text",
              visible: "true",
            },
            [
              node({
                accessibilityId: "31",
                bounds: "[20,400][500,480]",
                text: "last",
                type: "Text",
                visible: "true",
              }),
            ],
          ),
        ],
      ),
      node(
        {
          accessibilityId: "29",
          bounds: "[0,0][1080,180]",
          focused: "false",
          hostWindowId: "29",
          id: "session29",
          type: "WindowScene",
          visible: "true",
        },
        [
          node({
            accessibilityId: "status-node",
            bounds: "[0,0][1080,180]",
            hostWindowId: "29",
            id: "status-text",
            text: "Status",
            type: "Text",
            visible: "true",
          }),
        ],
      ),
    ],
  )
}

describe("parseUiSelector", () => {
  it("parses all operators, quoted values, regex and a trailing index", () => {
    const parsed = parseUiSelector(
      'text*=Hello,key^="nav_",type$=Button,description/="^weather|clock$"i,id=main[last]',
    )

    expect(parsed.terms.map((term) => term.operator)).toEqual(["*=", "^=", "$=", "/=", "="])
    expect(parsed.terms[1].value).toBe("nav_")
    expect(parsed.terms[3].regex?.flags).toBe("i")
    expect(parsed.terms[3].regex?.test("Weather")).toBe(true)
    expect(parsed.terms[4].value).toBe("main")
    expect(parsed.index).toBe(-1)
  })

  it("parses numeric indexes and keeps commas inside quoted values", () => {
    const parsed = parseUiSelector('text="a,b",desc=\'quoted, value\'[2]')
    expect(parsed.terms).toHaveLength(2)
    expect(parsed.terms[0].value).toBe("a,b")
    expect(parsed.terms[1].property).toBe("description")
    expect(parsed.terms[1].value).toBe("quoted, value")
    expect(parsed.index).toBe(2)
    expect(parseUiSelector("type=Text[-1]").index).toBe(-1)
  })

  it("supports regex literals and empty values", () => {
    const parsed = parseUiSelector('text="",description/="^a,b$"i')
    expect(parsed.terms[0].value).toBe("")
    expect(parsed.terms[0].operator).toBe("=")
    expect(parsed.terms[1].regex?.test("A,B")).toBe(true)
  })

  it("rejects empty, malformed and duplicate selectors", () => {
    expect(() => parseUiSelector("   ")).toThrowError(HarmonyError)
    expect(() => parseUiSelector("text")).toThrowError(/无法识别表达式/)
    expect(() => parseUiSelector("id=a,id=b")).toThrowError(/重复的属性/)
    expect(() => parseUiSelector("desc=a,description=b")).toThrowError(/重复的属性/)
    expect(() => parseUiSelector('text="unterminated')).toThrowError(/引号没有闭合/)
    expect(() => parseUiSelector("text/=[")).toThrowError(/无效的 regex/)
    expect(() => parseUiSelector("text=a[not-an-index]")).toThrowError(/无效索引/)
  })
})

describe("UI bounds", () => {
  it("parses bounds and calculates the center", () => {
    const bounds = parseUiBounds("[508,229][617,278]")
    expect(bounds).toEqual({
      x: 508,
      y: 229,
      left: 508,
      top: 229,
      right: 617,
      bottom: 278,
      width: 109,
      height: 49,
      centerX: 562.5,
      centerY: 253.5,
    })
    expect(uiBoundsCenter(bounds!)).toEqual({ x: 562.5, y: 253.5 })
    expect(parseUiBounds("not bounds")).toBeUndefined()
  })
})

describe("flattenUiNodes", () => {
  it("inherits window ids, records parent/path and filters invisible nodes", () => {
    const nodes = flattenUiNodes(layout())
    const card = nodes.find((entry) => entry.id === "forecast-card")
    const clock = nodes.find((entry) => entry.accessibilityId === "clock-access")

    expect(card).toBeDefined()
    expect(card?.windowId).toBe("11")
    expect(card?.depth).toBe(2)
    expect(card?.path).toBe("0/0/0")
    expect(card?.centerX).toBe(260)
    expect(card?.centerY).toBe(240)
    expect(clock?.parent?.id).toBe("forecast-card")
    expect(nodes.some((entry) => entry.text === "hidden")).toBe(false)
    expect(nodes.filter((entry) => entry.isWindowScene).map((entry) => entry.isFocusedWindow)).toEqual([
      true,
      false,
    ])
    expect(JSON.stringify(clock)).not.toContain("parent")
  })

  it("can include invisible nodes", () => {
    const nodes = flattenUiNodes(layout(), { includeInvisible: true })
    expect(nodes.some((entry) => entry.text === "hidden")).toBe(true)
  })
})

describe("matchUiSelector and findUiNodes", () => {
  it("matches desc aliases, booleans and accessibilityId fallback", () => {
    const nodes = flattenUiNodes(layout())
    const card = nodes.find((entry) => entry.id === "forecast-card")!
    const clock = nodes.find((entry) => entry.accessibilityId === "clock-access")!

    expect(matchUiSelector(card, "description*=Weather,clickable=TRUE")).toBe(true)
    expect(matchUiSelector(clock, "id=clock-access")).toBe(true)
    expect(matchUiSelector(clock, "text=10:30,type=Text")).toBe(true)
  })

  it("defaults to the focused WindowScene and supports window targeting", () => {
    const focused = findUiNodes(layout(), "type=Text", { all: true })
    expect(focused.map((entry) => entry.text)).toEqual(["10:30", "", "last"])

    expect(findUiNodes(layout(), "text=Status")).toEqual([])
    expect(findUiNodes(layout(), "text=Status", { window: 29 })).toHaveLength(1)
    expect(findUiNodes(layout(), "type=WindowScene", { all: true, includeUnfocused: true })).toHaveLength(2)
  })

  it("applies selector and option indexes and matches empty values", () => {
    expect(findUiNodes(layout(), "type=Text[last]")[0].text).toBe("last")
    expect(findUiNodes(layout(), "type=Text", { index: 1 })[0].text).toBe("")
    expect(findUiNodes(layout(), 'text=""')).toHaveLength(1)
  })
})

describe("waitForUiMatches", () => {
  it("waits for a node to appear", async () => {
    const empty = node({}, [])
    let reads = 0
    const matches = await waitForUiMatches(
      () => {
        reads += 1
        return reads < 3 ? empty : layout()
      },
      "text=Status",
      { window: 29, timeoutMs: 200, intervalMs: 5 },
    )
    expect(matches[0].text).toBe("Status")
    expect(reads).toBe(3)
  })

  it("waits for a node to disappear", async () => {
    let reads = 0
    const matches = await waitForUiMatches(
      () => {
        reads += 1
        return reads < 3 ? layout() : node({}, [])
      },
      "text=Status",
      { window: 29, disappear: true, timeoutMs: 200, intervalMs: 5 },
    )
    expect(matches).toEqual([])
    expect(reads).toBe(3)
  })

  it("throws UI_NODE_NOT_FOUND with selector and timeout on timeout", async () => {
    let error: unknown
    try {
      await waitForUiMatches(() => layout(), "text=missing", {
        timeoutMs: 15,
        intervalMs: 5,
      })
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(HarmonyError)
    expect((error as HarmonyError).code).toBe("UI_NODE_NOT_FOUND")
    expect((error as HarmonyError).message).toContain("text=missing")
    expect((error as HarmonyError).message).toContain("timeoutMs=15")
  })

  it("honors AbortSignal cancellation", async () => {
    const controller = new AbortController()
    const waiting = waitForUiMatches(() => layout(), "text=missing", {
      timeoutMs: 1000,
      intervalMs: 20,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 10)

    await expect(waiting).rejects.toMatchObject({ code: "CANCELLED" })
  })
})
