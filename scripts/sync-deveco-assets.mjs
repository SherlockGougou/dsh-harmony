#!/usr/bin/env node
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import AdmZip from "adm-zip"

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "..")
const packageRoot = resolve(repoRoot, "packages", "harmony-docs")
const packageJsonPath = join(packageRoot, "package.json")
const upstreamManifestPath = join(repoRoot, "upstream", "manifest.json")
const catalogs = [
  { id: 0, name: "harmonyos-guides", title: "开发指南" },
  { id: 1, name: "harmonyos-references", title: "API参考" },
  { id: 2, name: "best-practices", title: "最佳实践" },
  { id: 3, name: "harmonyos-faqs", title: "FAQ" },
  { id: 4, name: "harmonyos-releases", title: "版本说明" },
  { id: 5, name: "harmonyos-roadmap", title: "变更预告" },
]

function toPosix(path) {
  return path.split(sep).join("/")
}

function toFsPath(path) {
  return path.split("/").join(sep)
}

function hashFile(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function readPackage(path) {
  try {
    return JSON.parse(readFileSync(join(path, "package.json"), "utf8"))
  } catch {
    return undefined
  }
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function walkFiles(root, prefix = "") {
  const result = []
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      result.push(...walkFiles(full, name))
    } else if (entry.isFile() || (entry.isSymbolicLink() && statSync(full).isFile())) {
      result.push(name)
    }
  }
  return result
}

function legacyBundle(path) {
  if (!existsSync(path)) return undefined
  const packageJson = readPackage(path)
  if (packageJson?.name !== "@deveco/deveco-cli-common") return undefined
  if (!isFile(join(path, "docs.zip")) || !isFile(join(path, "index.zip"))) return undefined
  if (!isFile(join(path, "SKILL.md"))) return undefined
  if (!isFile(join(path, "src", "resources", "arkts-check.cjs"))) return undefined
  if (!isDirectory(join(path, "templates"))) return undefined
  return {
    kind: "legacy",
    version: String(packageJson.version),
    docsVersion: String(packageJson.version),
    commonRoot: path,
    docsRoot: path,
    cliRoot: undefined,
    knowledgebaseRoot: undefined,
    skillPath: join(path, "SKILL.md"),
    arktsPath: join(path, "src", "resources", "arkts-check.cjs"),
    templatesRoot: join(path, "templates"),
  }
}

function splitBundle(commonRoot, knowledgebaseRoot, cliRoot) {
  if (!commonRoot || !knowledgebaseRoot) return undefined
  const commonPackage = readPackage(commonRoot)
  const knowledgebasePackage = readPackage(knowledgebaseRoot)
  if (commonPackage?.name !== "@deveco/deveco-cli-common") return undefined
  if (knowledgebasePackage?.name !== "@deveco/deveco-cli-knowledgebase") return undefined
  if (!isFile(join(knowledgebaseRoot, "docs.zip")) || !isFile(join(knowledgebaseRoot, "index.zip"))) return undefined
  const skillPath = [
    join(commonRoot, "skills", "deveco-cli", "SKILL.md"),
    join(commonRoot, "SKILL.md"),
  ].find(isFile)
  const arktsPath = join(commonRoot, "src", "resources", "arkts-check.cjs")
  if (!skillPath || !isFile(arktsPath) || !isDirectory(join(commonRoot, "templates"))) return undefined
  return {
    kind: "split",
    version: String(commonPackage.version),
    docsVersion: String(knowledgebasePackage.version),
    commonRoot,
    docsRoot: knowledgebaseRoot,
    cliRoot,
    knowledgebaseRoot,
    skillPath,
    arktsPath,
    templatesRoot: join(commonRoot, "templates"),
  }
}

function resolveBundle(candidate) {
  if (!candidate || !existsSync(candidate)) return undefined
  const path = resolve(candidate)
  const packageJson = readPackage(path)

  if (packageJson?.name === "@deveco/deveco-cli-common") {
    const legacy = legacyBundle(path)
    if (legacy) return legacy
    const knowledgebase = [
      join(dirname(path), "deveco-cli-knowledgebase"),
      join(dirname(dirname(path)), "deveco-cli-knowledgebase"),
    ].find(isDirectory)
    return splitBundle(path, knowledgebase)
  }

  if (packageJson?.name === "@deveco/deveco-cli-knowledgebase") {
    const common = [
      join(dirname(path), "deveco-cli-common"),
      join(dirname(dirname(path)), "deveco-cli-common"),
    ].find(isDirectory)
    return splitBundle(common, path)
  }

  const isCliPackage = packageJson?.name === "@deveco/deveco-cli"
  const cliRoot = isCliPackage ? path : join(path, "node_modules", "@deveco", "deveco-cli")
  const commonInCli = join(cliRoot, "node_modules", "@deveco", "deveco-cli-common")
  const knowledgebaseInCli = join(cliRoot, "node_modules", "@deveco", "deveco-cli-knowledgebase")
  const split = splitBundle(commonInCli, knowledgebaseInCli, cliRoot)
  if (split) return split

  if (isCliPackage) {
    return splitBundle(commonInCli, knowledgebaseInCli, path)
  }

  return legacyBundle(path)
}

function desktopCandidates() {
  const roots = [
    join(homedir(), "Library", "Application Support", "DevEco Code Desktop", "cli-runtime"),
    join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "DevEco Code Desktop", "cli-runtime"),
  ]
  const result = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    const versions = readdirSync(root)
      .filter((name) => isDirectory(join(root, name)))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    for (const version of versions) {
      result.push(join(root, version, "node_modules", "@deveco", "deveco-cli"))
      result.push(join(root, version, "node_modules", "@deveco", "deveco-cli-common"))
    }
  }
  return result
}

function findDefaultSource() {
  const candidates = []
  const envPath = process.env.DEVECO_CLI_COMMON_PATH?.trim() || process.env.DEVECO_CLI_ROOT?.trim()
  if (envPath) candidates.push(resolve(envPath))

  for (const base of [
    "/opt/homebrew/lib/node_modules",
    "/usr/local/lib/node_modules",
    join(homedir(), ".npm-global", "lib", "node_modules"),
    join(homedir(), "Library", "pnpm", "global", "5", "node_modules"),
    join(homedir(), ".local", "share", "pnpm", "global", "5", "node_modules"),
  ]) {
    candidates.push(join(base, "@deveco", "deveco-cli"))
    candidates.push(join(base, "@deveco", "deveco-cli-common"))
    candidates.push(join(base, "@deveco", "deveco-code", "node_modules", "@deveco", "deveco-cli-common"))
  }
  candidates.push(...desktopCandidates())

  const require = createRequire(import.meta.url)
  for (const specifier of [
    "@deveco/deveco-cli/package.json",
    "@deveco/deveco-cli-common/package.json",
  ]) {
    try {
      const resolved = require.resolve(specifier)
      candidates.push(dirname(resolved))
    } catch {
      // 某些安装只提供 CLI 入口；继续尝试其他已知位置
    }
  }

  for (const candidate of candidates) {
    const bundle = resolveBundle(candidate)
    if (bundle) return bundle
  }
  return undefined
}

function resolveSource(sourceArgument) {
  if (sourceArgument) {
    const source = resolve(sourceArgument)
    const candidates = [
      source,
      join(source, "node_modules", "@deveco", "deveco-cli"),
      join(source, "node_modules", "@deveco", "deveco-cli-common"),
    ]
    for (const candidate of candidates) {
      const bundle = resolveBundle(candidate)
      if (bundle) return bundle
    }
    throw new Error(`--source 中找不到 devecocli common/knowledgebase 资产：${source}`)
  }
  const bundle = findDefaultSource()
  if (!bundle) {
    throw new Error("找不到 devecocli 资产；请安装 @deveco/deveco-cli，或使用 --source 指定安装目录")
  }
  return bundle
}

function assetPlan(bundle) {
  const plan = [
    { path: "docs.zip", source: join(bundle.docsRoot, "docs.zip") },
    { path: "index.zip", source: join(bundle.docsRoot, "index.zip") },
    { path: "SKILL.md", source: bundle.skillPath },
    { path: "src/resources/arkts-check.cjs", source: bundle.arktsPath },
  ]
  for (const file of walkFiles(bundle.templatesRoot)) {
    plan.push({ path: `templates/${file}`, source: join(bundle.templatesRoot, toFsPath(file)) })
  }
  return plan
}

function collectAssetFiles(bundle) {
  return assetPlan(bundle)
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((item) => ({
      path: item.path,
      source: item.source,
      bytes: statSync(item.source).size,
      sha256: hashFile(item.source),
    }))
}

function inspectIndex(docsRoot, docsZipSha256) {
  const indexPath = join(docsRoot, "index.zip")
  const zip = new AdmZip(indexPath)
  const metaEntry = zip.getEntry("build-meta.json")
  if (!metaEntry) throw new Error("index.zip 缺少 build-meta.json")
  const buildMeta = JSON.parse(metaEntry.getData().toString("utf8"))
  if (buildMeta.docsZipSha256 !== docsZipSha256) {
    throw new Error(`docs.zip 与 index.zip 不匹配：${docsZipSha256} != ${String(buildMeta.docsZipSha256)}`)
  }

  const searchEntry = zip.getEntry("search.db")
  if (!searchEntry) throw new Error("index.zip 缺少 search.db")

  const temporaryDirectory = mkdtempSync(join(tmpdir(), "dsh-harmony-docs-"))
  try {
    const searchDbPath = join(temporaryDirectory, "search.db")
    writeFileSync(searchDbPath, searchEntry.getData())
    const searchDbSha256 = hashFile(searchDbPath)
    const database = new DatabaseSync(searchDbPath, { readOnly: true })
    try {
      const documents = Number(database.prepare("SELECT COUNT(*) AS count FROM documents").get().count)
      const segments = Number(database.prepare("SELECT COUNT(*) AS count FROM segments").get().count)
      return { searchDbSha256, documents, segments }
    } finally {
      database.close()
    }
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

function collectToolHelp(commonRoot) {
  const entry = join(commonRoot, "dist", "cli.js")
  if (!existsSync(entry)) return { error: "dist/cli.js 不存在" }
  const commands = [
    [],
    ["build"],
    ["run"],
    ["device"],
    ["log"],
    ["docs"],
    ["docs", "update"],
    ["check"],
    ["ui"],
    ["device", "list"],
    ["docs", "search"],
    ["docs", "read"],
    ["docs", "catalog"],
    ["check", "arkts"],
    ["ui", "screenshot"],
    ["ui", "layout"],
    ["ui", "click"],
    ["ui", "text"],
  ]
  const result = {}
  for (const command of commands) {
    const key = command.join(" ") || "root"
    const child = spawnSync(process.execPath, [entry, ...command, "--help"], {
      encoding: "utf8",
      env: {
        ...process.env,
        DEVECO_CLI_SKIP_VERSION_CHECK: "1",
        DEVECO_CLI_DISABLE_UPDATE: "all",
        DEVECO_CLI_DISABLE_TELEMETRY: "1",
      },
    })
    result[key] =
      child.status === 0
        ? (child.stdout || child.stderr).trim()
        : `help failed (exit ${child.status ?? child.signal}): ${(child.stderr || child.stdout).trim()}`
  }
  return result
}

function buildExpectedManifest(bundle) {
  const files = collectAssetFiles(bundle)
  const docsZip = files.find((file) => file.path === "docs.zip")
  const indexZip = files.find((file) => file.path === "index.zip")
  if (!docsZip || !indexZip) throw new Error("资产清单缺少 docs.zip 或 index.zip")

  const index = inspectIndex(bundle.docsRoot, docsZip.sha256)
  return {
    manifest: {
      schema: 1,
      devecoCliVersion: bundle.version,
      docsVersion: bundle.docsVersion,
      syncedAt: new Date().toISOString(),
      docsZip: "docs.zip",
      indexZip: "index.zip",
      docsZipSha256: docsZip.sha256,
      indexZipSha256: indexZip.sha256,
      searchDbSha256: index.searchDbSha256,
      documents: index.documents,
      segments: index.segments,
      catalogs,
      toolHelp: collectToolHelp(bundle.commonRoot),
      files: files.map(({ source, ...file }) => file),
    },
    version: bundle.version,
    copyPlan: files.map(({ path, source }) => ({ path, source })),
  }
}

function comparableManifest(manifest) {
  return {
    schema: manifest.schema,
    devecoCliVersion: manifest.devecoCliVersion,
    docsVersion: manifest.docsVersion,
    docsZip: manifest.docsZip,
    indexZip: manifest.indexZip,
    docsZipSha256: manifest.docsZipSha256,
    indexZipSha256: manifest.indexZipSha256,
    searchDbSha256: manifest.searchDbSha256,
    documents: manifest.documents,
    segments: manifest.segments,
    catalogs: manifest.catalogs,
    toolHelp: manifest.toolHelp,
    files: manifest.files,
  }
}

function verifyPackagePointer(version) {
  const differences = []
  let packageJson
  try {
    packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"))
  } catch (error) {
    return [`package.json 无法解析：${error instanceof Error ? error.message : String(error)}`]
  }
  const assets = `deveco/${version}`
  if (packageJson.dshHarmonyDocs?.assets !== assets) {
    differences.push(`package.json dshHarmonyDocs.assets 应为 ${assets}`)
  }
  if (packageJson.dshHarmonyDocs?.devecoCli !== version) {
    differences.push(`package.json dshHarmonyDocs.devecoCli 应为 ${version}`)
  }
  if (packageJson.exports?.["./manifest.json"] !== `./${assets}/manifest.json`) {
    differences.push(`package.json exports["./manifest.json"] 应指向 ./${assets}/manifest.json`)
  }
  return differences
}

function updatePackagePointer(version) {
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"))
  const assets = `deveco/${version}`
  packageJson.dshHarmonyDocs = {
    ...(packageJson.dshHarmonyDocs ?? {}),
    assets,
    devecoCli: version,
  }
  packageJson.exports = {
    ...(packageJson.exports ?? {}),
    "./manifest.json": `./${assets}/manifest.json`,
  }
  writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`)
}

function verifyUpstreamAssets(version) {
  try {
    const manifest = JSON.parse(readFileSync(upstreamManifestPath, "utf8"))
    if (manifest.assets?.devecoCliVersion === version) return []
    return [`upstream/manifest.json assets.devecoCliVersion 应为 ${version}`]
  } catch (error) {
    return [`upstream/manifest.json 无法解析：${error instanceof Error ? error.message : String(error)}`]
  }
}

function updateUpstreamAssets(version) {
  const manifest = JSON.parse(readFileSync(upstreamManifestPath, "utf8"))
  manifest.assets = {
    package: "@dsh-harmony/harmony-docs",
    version: "0.1.0",
    ...(manifest.assets ?? {}),
    devecoCliVersion: version,
  }
  writeFileSync(upstreamManifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}

function verifyTarget(targetRoot, expected, version) {
  const differences = []
  differences.push(...verifyPackagePointer(version))
  differences.push(...verifyUpstreamAssets(version))
  const manifestPath = join(targetRoot, "manifest.json")
  if (!existsSync(manifestPath)) {
    differences.push("manifest.json 不存在")
  } else {
    let actual
    try {
      actual = JSON.parse(readFileSync(manifestPath, "utf8"))
    } catch (error) {
      differences.push(`manifest.json 无法解析：${error instanceof Error ? error.message : String(error)}`)
    }
    if (actual) {
      const expectedValues = comparableManifest(expected)
      const actualValues = comparableManifest(actual)
      for (const key of Object.keys(expectedValues)) {
        if (JSON.stringify(actualValues[key]) !== JSON.stringify(expectedValues[key])) {
          differences.push(`manifest.${key} 不一致`)
        }
      }
    }
  }

  for (const file of expected.files) {
    const path = join(targetRoot, toFsPath(file.path))
    if (!existsSync(path)) {
      differences.push(`缺少文件：${file.path}`)
      continue
    }
    const size = statSync(path).size
    if (size !== file.bytes) {
      differences.push(`文件大小不一致：${file.path} (${size} != ${file.bytes})`)
      continue
    }
    if (hashFile(path) !== file.sha256) differences.push(`文件哈希不一致：${file.path}`)
  }
  return differences
}

function writeAssets(copyPlan, targetRoot, expected) {
  rmSync(targetRoot, { recursive: true, force: true })
  mkdirSync(targetRoot, { recursive: true })
  for (const item of copyPlan) {
    const destination = join(targetRoot, toFsPath(item.path))
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(item.source, destination)
  }
  writeFileSync(join(targetRoot, "manifest.json"), `${JSON.stringify(expected, null, 2)}\n`)
}

function parseArguments(argv) {
  let source
  let mode
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === "--source") {
      source = argv[index + 1]
      if (!source) throw new Error("--source 需要一个目录参数")
      index += 1
    } else if (argument === "--check" || argument === "--write") {
      if (mode && mode !== argument.slice(2)) throw new Error("--check 和 --write 不能同时使用")
      mode = argument.slice(2)
    } else if (argument === "--help" || argument === "-h") {
      console.log("用法：node scripts/sync-deveco-assets.mjs [--source <dir>] [--check|--write]")
      process.exit(0)
    } else {
      throw new Error(`未知参数：${argument}`)
    }
  }
  return { source, mode: mode ?? "check" }
}

async function main() {
  const { source: sourceArgument, mode } = parseArguments(process.argv.slice(2))
  const bundle = resolveSource(sourceArgument)
  const { manifest: expected, version, copyPlan } = buildExpectedManifest(bundle)
  const targetRoot = join(packageRoot, "deveco", version)

  if (mode === "write") {
    writeAssets(copyPlan, targetRoot, expected)
    updatePackagePointer(version)
    updateUpstreamAssets(version)
    const differences = verifyTarget(targetRoot, expected, version)
    console.log(
      JSON.stringify(
        {
          ok: differences.length === 0,
          mode,
          source: bundle.cliRoot ?? bundle.commonRoot,
          target: targetRoot,
          kind: bundle.kind,
          manifest: expected,
          differences,
        },
        null,
        2,
      ),
    )
    if (differences.length > 0) process.exitCode = 1
    return
  }

  const differences = verifyTarget(targetRoot, expected, version)
  console.log(
    JSON.stringify(
      {
        ok: differences.length === 0,
        mode,
        source: bundle.cliRoot ?? bundle.commonRoot,
        target: targetRoot,
        kind: bundle.kind,
        manifest: expected,
        differences,
      },
      null,
      2,
    ),
  )
  if (differences.length > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  )
  process.exitCode = 1
})
