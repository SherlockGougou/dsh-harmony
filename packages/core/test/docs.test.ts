import { createHash } from "node:crypto"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import AdmZip from "adm-zip"
import { afterEach, describe, expect, it } from "vitest"
import {
  harmonyDocsCacheRoot,
  listHarmonyDocCatalogs,
  readHarmonyDoc,
  searchHarmonyDocs,
} from "../src/docs.js"

const dirs: string[] = []

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex")
}

function createAssets(): { root: string; home: string } {
  const root = mkdtempSync(join(tmpdir(), "dsh-harmony-docs-"))
  const home = mkdtempSync(join(tmpdir(), "dsh-harmony-home-"))
  dirs.push(root, home)

  const docs = new AdmZip()
  docs.addFile("guide/navigation.md", Buffer.from("# Navigation\n\nArkUI 导航组件", "utf8"))
  docs.addFile("reference/button.md", Buffer.from("# Button\n\n按钮组件", "utf8"))
  docs.addFile("kb/source/guide/navigation-v2.md", Buffer.from("# Navigation V2\n\n新布局", "utf8"))
  const docsPath = join(root, "docs.zip")
  docs.writeZip(docsPath)

  const dbPath = join(root, "search.db")
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY,
      document_id TEXT NOT NULL UNIQUE,
      catalog_id INTEGER NOT NULL,
      doc_title TEXT NOT NULL
    );
    CREATE TABLE segments (
      id INTEGER PRIMARY KEY,
      doc_id INTEGER NOT NULL,
      section_title TEXT NOT NULL DEFAULT '',
      lead_text TEXT NOT NULL DEFAULT '',
      search_text TEXT NOT NULL,
      excerpt_truncated INTEGER NOT NULL DEFAULT 0
    );
    CREATE VIRTUAL TABLE segments_fts USING fts5(search_text);
    INSERT INTO documents VALUES (1, 'guide/navigation', 0, 'Navigation');
    INSERT INTO documents VALUES (2, 'reference/button', 1, 'Button');
    INSERT INTO segments VALUES (1, 1, 'Navigation', 'ArkUI 导航组件', 'Navigation ArkUI 导航组件', 0);
    INSERT INTO segments VALUES (2, 2, 'Button', '按钮组件', 'Button 按钮组件', 0);
    INSERT INTO segments_fts(rowid, search_text) VALUES (1, 'Navigation ArkUI 导航组件');
    INSERT INTO segments_fts(rowid, search_text) VALUES (2, 'Button 按钮组件');
  `)
  db.close()
  const dbBytes = readFileSync(dbPath)

  const index = new AdmZip()
  index.addFile("search.db", dbBytes)
  const indexPath = join(root, "index.zip")
  index.writeZip(indexPath)
  rmSync(dbPath)

  const docsBytes = readFileSync(docsPath)
  const indexBytes = readFileSync(indexPath)
  const manifest = {
    devecoCliVersion: "1.3.12",
    syncedAt: "2026-11-30T00:00:00.000Z",
    docsZip: "docs.zip",
    indexZip: "index.zip",
    docsZipSha256: sha256(docsBytes),
    indexZipSha256: sha256(indexBytes),
    searchDbSha256: sha256(dbBytes),
    documents: 2,
    segments: 2,
    catalogs: [
      { id: 0, name: "harmonyos-guides", title: "开发指南" },
      { id: 1, name: "harmonyos-references", title: "API参考" },
    ],
  }
  writeFileSync(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
  return { root, home }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("offline HarmonyOS docs", () => {
  it("searches the bundled FTS index and extracts search.db on first use", () => {
    const { root, home } = createAssets()
    const env = { ...process.env, DSH_HOME: home }
    const results = searchHarmonyDocs(["Navigation"], { assetsRoot: root, env })
    expect(results).toEqual([
      expect.objectContaining({
        title: "Navigation",
        documentId: "guide/navigation",
        sectionTitle: "Navigation",
      }),
    ])
    const cached = join(harmonyDocsCacheRoot(env), "1.3.12", "search.db")
    expect(readFileSync(cached).length).toBeGreaterThan(0)
  })

  it("filters by catalog name", () => {
    const { root, home } = createAssets()
    const env = { ...process.env, DSH_HOME: home }
    const results = searchHarmonyDocs(["Button"], { assetsRoot: root, env, catalog: "harmonyos-references" })
    expect(results.map((item) => item.documentId)).toEqual(["reference/button"])
  })

  it("reads full Markdown content and lists catalogs", () => {
    const { root, home } = createAssets()
    const env = { ...process.env, DSH_HOME: home }
    expect(readHarmonyDoc("guide/navigation", { assetsRoot: root, env })).toContain("# Navigation")
    expect(readHarmonyDoc("guide/navigation-v2", { assetsRoot: root, env })).toContain("# Navigation V2")
    expect(listHarmonyDocCatalogs({ assetsRoot: root, env }).map((item) => item.name)).toEqual([
      "harmonyos-guides",
      "harmonyos-references",
    ])
  })

  it("rejects path traversal document ids", () => {
    const { root, home } = createAssets()
    const env = { ...process.env, DSH_HOME: home }
    expect(() => readHarmonyDoc("../secret", { assetsRoot: root, env })).toThrowError(/路径穿越/)
    expect(() => readHarmonyDoc("/etc/passwd", { assetsRoot: root, env })).toThrowError(/不合法/)
  })

  it("does not leave a stale marker when rebuilding the cache", () => {
    const { root, home } = createAssets()
    const env = { ...process.env, DSH_HOME: home }
    const cache = harmonyDocsCacheRoot(env)
    mkdirSync(join(cache, "1.3.12"), { recursive: true })
    writeFileSync(join(cache, "1.3.12", "search.db"), "broken")
    searchHarmonyDocs(["Navigation"], { assetsRoot: root, env })
    expect(readFileSync(join(cache, "1.3.12", "search.db")).subarray(0, 6).toString()).toBe("SQLite")
  })

  it("reports a missing documentation archive", () => {
    const { root, home } = createAssets()
    rmSync(join(root, "docs.zip"))
    rmSync(join(root, "index.zip"))
    const env = { ...process.env, DSH_HOME: home }
    expect(() => searchHarmonyDocs(["Navigation"], { assetsRoot: root, env })).toThrowError(/文档索引不存在/)
  })
})
