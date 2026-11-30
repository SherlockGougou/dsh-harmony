import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { DatabaseSync } from "node:sqlite"
import AdmZip from "adm-zip"
import { HarmonyError } from "./errors.js"

export interface HarmonyDocsCatalog {
  id: number
  name: string
  title: string
}

export interface HarmonyDocsManifest {
  devecoCliVersion: string
  docsVersion?: string
  syncedAt?: string
  docsZip: string
  indexZip: string
  docsZipSha256: string
  indexZipSha256: string
  searchDbSha256: string
  documents: number
  segments: number
  catalogs: HarmonyDocsCatalog[]
  toolHelp?: Record<string, string>
}

export interface HarmonyDocsAssets {
  root: string
  manifestPath: string
  manifest: HarmonyDocsManifest
  source: "explicit" | "env" | "package" | "cache"
}

export interface DocsSearchResult {
  title: string
  documentId: string
  sectionTitle?: string
  snippet: string
}

export interface DocsSearchOptions {
  catalog?: string
  limit?: number
  assetsRoot?: string
  env?: NodeJS.ProcessEnv
}

interface DocsRow {
  document_id: string
  doc_title: string
  section_title: string
  lead_text: string
  excerpt_truncated: number
  catalog_id: number
  rank: number
}

interface DbCache {
  path: string
  mtimeMs: number
  db: DatabaseSync
}

const require = createRequire(import.meta.url)
let dbCache: DbCache | undefined
let docsZipCache: { path: string; mtimeMs: number; zip: AdmZip } | undefined
const verifiedDocsZips = new Set<string>()
const verifiedSearchDbs = new Set<string>()

export function harmonyDocsCacheRoot(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.DSH_HOME?.trim() || join(env.HOME ?? homedir(), ".dsh")
  return join(home, "plugin-data", "dsh-harmony", "docs")
}

function readManifest(root: string): HarmonyDocsManifest | undefined {
  const manifestPath = join(root, "manifest.json")
  if (!existsSync(manifestPath)) return undefined
  try {
    return JSON.parse(readFileSync(manifestPath, "utf8")) as HarmonyDocsManifest
  } catch (error) {
    throw new HarmonyError("DOCS_ASSET_INVALID", `文档资产清单无法解析：${manifestPath}`, error)
  }
}

function packageAssetsRoot(): string | undefined {
  try {
    const packageJsonPath = require.resolve("@dsh-harmony/harmony-docs/package.json")
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      dshHarmonyDocs?: { assets?: string }
    }
    const assets = packageJson.dshHarmonyDocs?.assets
    return assets ? resolve(dirname(packageJsonPath), assets) : undefined
  } catch {
    return undefined
  }
}

function cachedAssetsRoots(env: NodeJS.ProcessEnv): string[] {
  const roots = [
    join(harmonyDocsCacheRoot(env), "current"),
    join(env.DSH_HOME?.trim() || join(env.HOME ?? homedir(), ".dsh"), "plugin-data", "dsh-harmony", "deveco"),
  ]
  const result: string[] = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    if (root.endsWith("current")) {
      result.push(root)
      continue
    }
    try {
      for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))) {
        if (entry.isDirectory()) result.push(join(root, entry.name))
      }
    } catch {
      // 缓存目录不可读时继续尝试其他来源
    }
  }
  return result
}

function assetCandidates(env: NodeJS.ProcessEnv, explicit?: string): Array<{ root: string; source: HarmonyDocsAssets["source"] }> {
  const candidates: Array<{ root: string; source: HarmonyDocsAssets["source"] }> = []
  if (explicit) candidates.push({ root: resolve(explicit), source: "explicit" })
  const envRoot = env.DSH_HARMONY_DOCS_ROOT?.trim()
  if (envRoot) candidates.push({ root: resolve(envRoot), source: "env" })
  const packaged = packageAssetsRoot()
  if (packaged) candidates.push({ root: packaged, source: "package" })
  for (const root of cachedAssetsRoots(env)) candidates.push({ root, source: "cache" })
  return candidates
}

export function resolveHarmonyDocsAssets(
  options: { assetsRoot?: string; env?: NodeJS.ProcessEnv } = {},
): HarmonyDocsAssets {
  const env = options.env ?? process.env
  for (const candidate of assetCandidates(env, options.assetsRoot)) {
    const manifest = readManifest(candidate.root)
    if (manifest) {
      return {
        root: candidate.root,
        manifestPath: join(candidate.root, "manifest.json"),
        manifest,
        source: candidate.source,
      }
    }
  }
  throw new HarmonyError(
    "DOCS_ASSET_MISSING",
    "未找到可用的 HarmonyOS 文档资产。请检查 @dsh-harmony/harmony-docs 是否完整安装，把文档同步到 $DSH_HOME/plugin-data/dsh-harmony/deveco/，或设置 DSH_HARMONY_DOCS_ROOT 指向包含 manifest.json 的目录。",
  )
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex")
}

function sha256File(path: string): string {
  return sha256(readFileSync(path))
}

function ensureDocsZip(assets: HarmonyDocsAssets): string {
  const path = resolve(assets.root, assets.manifest.docsZip)
  if (!existsSync(path)) {
    throw new HarmonyError(
      "DOCS_ASSET_INVALID",
      `文档压缩包不存在：${path}。请检查安装包完整性，或设置 DSH_HARMONY_DOCS_ROOT 指向完整资产目录。`,
    )
  }
  if (!verifiedDocsZips.has(path)) {
    const actual = sha256File(path)
    if (assets.manifest.docsZipSha256 && actual !== assets.manifest.docsZipSha256) {
      throw new HarmonyError("DOCS_ASSET_INVALID", `docs.zip 校验失败：期望 ${assets.manifest.docsZipSha256}，实际 ${actual}`)
    }
    verifiedDocsZips.add(path)
  }
  return path
}

function ensureSearchDb(assets: HarmonyDocsAssets, env: NodeJS.ProcessEnv): string {
  const versionRoot = join(harmonyDocsCacheRoot(env), assets.manifest.devecoCliVersion)
  const target = join(versionRoot, "search.db")
  const expected = assets.manifest.searchDbSha256
  if (existsSync(target)) {
    const stat = statSync(target)
    const cacheKey = `${target}:${stat.size}:${stat.mtimeMs}`
    if (verifiedSearchDbs.has(cacheKey) || !expected || sha256File(target) === expected) {
      verifiedSearchDbs.add(cacheKey)
      return target
    }
  }

  const indexPath = resolve(assets.root, assets.manifest.indexZip)
  if (!existsSync(indexPath)) {
    throw new HarmonyError(
      "DOCS_ASSET_INVALID",
      `文档索引不存在：${indexPath}。请检查安装包完整性，或设置 DSH_HARMONY_DOCS_ROOT 指向完整资产目录。`,
    )
  }
  const actualIndexHash = sha256File(indexPath)
  if (assets.manifest.indexZipSha256 && actualIndexHash !== assets.manifest.indexZipSha256) {
    throw new HarmonyError(
      "DOCS_ASSET_INVALID",
      `index.zip 校验失败：期望 ${assets.manifest.indexZipSha256}，实际 ${actualIndexHash}`,
    )
  }
  const zip = new AdmZip(indexPath)
  const entry = zip.getEntry("search.db")
  if (!entry) throw new HarmonyError("DOCS_ASSET_INVALID", `index.zip 中缺少 search.db：${indexPath}`)
  const data = entry.getData()
  const actualDbHash = sha256(data)
  if (expected && actualDbHash !== expected) {
    throw new HarmonyError("DOCS_ASSET_INVALID", `search.db 校验失败：期望 ${expected}，实际 ${actualDbHash}`)
  }
  mkdirSync(versionRoot, { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  writeFileSync(temporary, data)
  renameSync(temporary, target)
  const stat = statSync(target)
  verifiedSearchDbs.add(`${target}:${stat.size}:${stat.mtimeMs}`)
  return target
}

function openSearchDb(assets: HarmonyDocsAssets, env: NodeJS.ProcessEnv): DatabaseSync {
  const path = ensureSearchDb(assets, env)
  const stat = statSync(path)
  if (dbCache?.path === path && dbCache.mtimeMs === stat.mtimeMs) return dbCache.db
  dbCache?.db.close()
  const db = new DatabaseSync(path, { readOnly: true })
  dbCache = { path, mtimeMs: stat.mtimeMs, db }
  return db
}

function quoteFtsKeyword(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

function ftsExpression(keywords: string[]): string {
  const cleaned = keywords.map((keyword) => keyword.trim()).filter(Boolean)
  if (!cleaned.length) throw new HarmonyError("INVALID_ARGUMENT", "docs search 至少需要一个关键词")
  return cleaned.map(quoteFtsKeyword).join(" OR ")
}

function catalogId(assets: HarmonyDocsAssets, catalog: string): number | undefined {
  if (/^\d+$/.test(catalog)) return Number(catalog)
  return assets.manifest.catalogs.find((item) => item.name === catalog)?.id
}

function truncateSnippet(text: string, max = 240): string {
  const normalized = text.replace(/\s+/g, " ").trim()
  return normalized.length > max ? `${normalized.slice(0, max)}…` : normalized
}

export function searchHarmonyDocs(
  keywords: string[],
  options: DocsSearchOptions = {},
): DocsSearchResult[] {
  const env = options.env ?? process.env
  const assets = resolveHarmonyDocsAssets({ assetsRoot: options.assetsRoot, env })
  const db = openSearchDb(assets, env)
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50)
  const filterId = options.catalog ? catalogId(assets, options.catalog) : undefined
  if (options.catalog && filterId === undefined) {
    const available = assets.manifest.catalogs.map((item) => item.name).join(", ")
    throw new HarmonyError("INVALID_ARGUMENT", `未知文档目录：${options.catalog}。可用目录：${available}`)
  }
  const expression = ftsExpression(keywords)
  const sql = `
    SELECT d.document_id, d.doc_title, s.section_title, s.lead_text,
           s.excerpt_truncated, d.catalog_id, bm25(segments_fts) AS rank
    FROM segments_fts
    JOIN segments s ON s.id = segments_fts.rowid
    JOIN documents d ON d.id = s.doc_id
    WHERE segments_fts MATCH ?${filterId === undefined ? "" : " AND d.catalog_id = ?"}
    ORDER BY bm25(segments_fts)
    LIMIT ?
  `
  const params: Array<string | number> = filterId === undefined ? [expression, limit * 4] : [expression, filterId, limit * 4]
  const rows = db.prepare(sql).all(...params) as unknown as DocsRow[]
  const grouped = new Map<string, DocsRow>()
  for (const row of rows) {
    const current = grouped.get(row.document_id)
    if (!current || row.rank < current.rank) grouped.set(row.document_id, row)
  }
  return [...grouped.values()]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((row) => ({
      title: row.doc_title,
      documentId: row.document_id,
      sectionTitle: row.section_title || undefined,
      snippet: truncateSnippet(row.lead_text),
    }))
}

function safeDocumentId(documentId: string): string {
  const trimmed = documentId.trim()
  if (!trimmed || isAbsolute(trimmed) || trimmed.includes("\0")) {
    throw new HarmonyError("INVALID_ARGUMENT", "documentId 不合法")
  }
  const parts = trimmed.split(/[\\/]+/)
  if (parts.some((part) => part === ".." || part === "" || part === ".")) {
    throw new HarmonyError("INVALID_ARGUMENT", "documentId 不能包含路径穿越")
  }
  return trimmed
}

export function readHarmonyDoc(
  documentId: string,
  options: { assetsRoot?: string; env?: NodeJS.ProcessEnv } = {},
): string {
  const env = options.env ?? process.env
  const assets = resolveHarmonyDocsAssets({ assetsRoot: options.assetsRoot, env })
  const id = safeDocumentId(documentId)
  const path = ensureDocsZip(assets)
  const stat = statSync(path)
  let zip: AdmZip
  if (docsZipCache?.path === path && docsZipCache.mtimeMs === stat.mtimeMs) {
    zip = docsZipCache.zip
  } else {
    zip = new AdmZip(path)
    docsZipCache = { path, mtimeMs: stat.mtimeMs, zip }
  }
  const entry = zip.getEntry(`${id}.md`) ?? zip.getEntry(`kb/source/${id}.md`)
  if (!entry) throw new HarmonyError("DOCUMENT_NOT_FOUND", `文档不存在：${id}`)
  return entry.getData().toString("utf8")
}

export function listHarmonyDocCatalogs(
  options: { assetsRoot?: string; env?: NodeJS.ProcessEnv } = {},
): HarmonyDocsCatalog[] {
  return resolveHarmonyDocsAssets({ assetsRoot: options.assetsRoot, env: options.env }).manifest.catalogs
}

export function harmonyDocsStatus(
  options: { assetsRoot?: string; env?: NodeJS.ProcessEnv } = {},
): {
  available: boolean
  root?: string
  source?: HarmonyDocsAssets["source"]
  version?: string
  docsVersion?: string
  documents?: number
  searchDb?: string
  error?: string
} {
  const env = options.env ?? process.env
  try {
    const assets = resolveHarmonyDocsAssets({ assetsRoot: options.assetsRoot, env })
    const searchDb = ensureSearchDb(assets, env)
    return {
      available: true,
      root: assets.root,
      source: assets.source,
      version: assets.manifest.devecoCliVersion,
      docsVersion: assets.manifest.docsVersion ?? assets.manifest.devecoCliVersion,
      documents: assets.manifest.documents,
      searchDb,
    }
  } catch (error) {
    return {
      available: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * 仅用于诊断和测试，确保缓存目录不会越出 DSH 数据目录。
 */
export function assertDocsCacheInside(cacheRoot: string, candidate: string): void {
  if (!isInside(resolve(cacheRoot), resolve(candidate))) {
    throw new HarmonyError("INVALID_ARGUMENT", `文档缓存路径越界：${candidate}`)
  }
}
