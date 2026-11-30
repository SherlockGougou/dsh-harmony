import { describe, expect, it } from "vitest"
import { imageSize } from "../src/image-size.js"

describe("imageSize", () => {
  it("reads PNG dimensions from the IHDR header", () => {
    const buffer = Buffer.alloc(24)
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0)
    buffer.writeUInt32BE(1080, 16)
    buffer.writeUInt32BE(1920, 20)
    expect(imageSize(buffer)).toEqual({ width: 1080, height: 1920, format: "png" })
  })

  it("returns undefined for non-image bytes", () => {
    expect(imageSize(Buffer.from("not an image"))).toBeUndefined()
  })
})
