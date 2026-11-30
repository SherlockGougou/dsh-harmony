import { describe, expect, it } from "vitest"
import { asArray, parseJsonLoose } from "../src/json.js"

describe("parseJsonLoose", () => {
  it("finds a JSON payload surrounded by logs and ANSI color", () => {
    const text = "\u001b[32mINFO\u001b[0m starting\n{\"devices\":[{\"serial\":\"127.0.0.1:5555\"}]}\ndone"
    expect(parseJsonLoose(text)).toEqual({ devices: [{ serial: "127.0.0.1:5555" }] })
  })

  it("normalizes array wrappers", () => {
    expect(asArray({ data: [{ serial: "a" }] })).toEqual([{ serial: "a" }])
  })
})
