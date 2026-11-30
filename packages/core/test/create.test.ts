import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { createProject } from "../src/create.js"

const dirs: string[] = []
const docsRoot = join(process.cwd(), "packages", "harmony-docs", "deveco", "1.3.12")

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("createProject", () => {
  it("copies the public template and applies project identity", () => {
    const root = mkdtempSync(join(tmpdir(), "dsh-harmony-create-"))
    dirs.push(root)
    const project = join(root, "Demo App")
    const result = createProject({
      projectPath: project,
      appName: "Demo App",
      bundleName: "com.example.demo_app",
      deviceTypes: ["phone", "tablet"],
      sdkVersion: "6.1.0(23)",
      env: { ...process.env, DSH_HARMONY_DOCS_ROOT: docsRoot },
    })

    expect(result).toMatchObject({
      project,
      appName: "Demo App",
      bundleName: "com.example.demo_app",
    })
    expect(existsSync(join(project, ".gitignore"))).toBe(true)
    expect(existsSync(join(project, "entry", ".gitignore"))).toBe(true)
    expect(existsSync(join(project, "AppScope", "resources", "base", "media", "background.png"))).toBe(true)
    expect(existsSync(join(project, "entry", "src", "main", "resources", "base", "media", "startIcon.png"))).toBe(true)
    expect(readFileSync(join(project, "AppScope", "app.json5"), "utf8")).toContain(
      "com.example.demo_app",
    )
    expect(readFileSync(join(project, "AppScope", "resources", "base", "element", "string.json"), "utf8")).toContain(
      "Demo App",
    )
    expect(readFileSync(join(project, "build-profile.json5"), "utf8")).toContain(
      "6.1.0(23)",
    )
    expect(readFileSync(join(project, "entry", "src", "main", "module.json5"), "utf8")).toContain(
      "tablet",
    )
  })

  it("refuses non-empty destinations and invalid bundle names", () => {
    const root = mkdtempSync(join(tmpdir(), "dsh-harmony-create-"))
    dirs.push(root)
    const project = join(root, "Existing")
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, "keep.txt"), "keep")

    expect(() =>
      createProject({
        projectPath: project,
        bundleName: "com.example.demo",
        env: { ...process.env, DSH_HARMONY_DOCS_ROOT: docsRoot },
      }),
    ).toThrowError(/已存在且不为空/)

    expect(() =>
      createProject({
        projectPath: join(root, "Bad"),
        bundleName: "not a bundle",
        env: { ...process.env, DSH_HARMONY_DOCS_ROOT: docsRoot },
      }),
    ).toThrowError(/bundleName/)
  })
})
