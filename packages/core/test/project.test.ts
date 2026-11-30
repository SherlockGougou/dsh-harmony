import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { detectProject, findProjectRoot, isHarmonyProject } from "../src/project.js"

const dirs: string[] = []

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-project-"))
  dirs.push(dir)
  mkdirSync(join(dir, "AppScope"), { recursive: true })
  writeFileSync(
    join(dir, "AppScope", "app.json5"),
    `{
      // bundle identity
      "app": {
        "bundleName": "com.example.demo",
        "label": "Demo"
      }
    }`,
  )
  writeFileSync(
    join(dir, "build-profile.json5"),
    `{
      "app": {
        "products": [{ "name": "default" }, { "name": "oversea" }]
      },
      "modules": [{ "name": "entry" }, { "name": "feature" }]
    }`,
  )
  writeFileSync(join(dir, "oh-package.json5"), `{ "name": "demo" }`)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("HarmonyOS project detection", () => {
  it("detects a project and extracts bundle/products/modules", () => {
    const dir = fixture()
    expect(isHarmonyProject(dir)).toBe(true)
    expect(findProjectRoot(join(dir, "entry", "src"))).toBe(dir)
    const project = detectProject(dir)
    expect(project.root).toBe(dir)
    expect(project.bundleName).toBe("com.example.demo")
    expect(project.products).toEqual(["default", "oversea"])
    expect(project.modules).toEqual(["entry", "feature"])
    expect(project.appName).toBe("Demo")
    expect(project.warnings).toEqual([])
  })

  it("rejects a directory without HarmonyOS project files", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-empty-"))
    dirs.push(dir)
    expect(isHarmonyProject(dir)).toBe(false)
    expect(findProjectRoot(dir)).toBeUndefined()
    expect(() => detectProject(dir)).toThrowError(/不是 HarmonyOS 工程/)
  })
})
