#!/usr/bin/env node
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "..")
const pluginRoot = join(repoRoot, "packages", "dsh-plugin")
const docsRoot = join(repoRoot, "packages", "harmony-docs")
const releaseRoot = join(pluginRoot, "release")
const artifactPath = join(releaseRoot, "dsh-harmony.tgz")
const checksumPath = `${artifactPath}.sha256`

function fail(message) {
  throw new Error(message)
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"))
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" })
  if (result.error) throw result.error
  if (result.status !== 0) {
    fail(`${command} ${args.join(" ")} 失败：\n${result.stdout}\n${result.stderr}`)
  }
  return result.stdout
}

function requireFile(path, label) {
  if (!existsSync(path) || !statSync(path).isFile()) {
    fail(`${label} 不存在：${path}。请先运行 pnpm build。`)
  }
}

function stagePackage(stagingRoot) {
  const pluginPackage = readJson(join(pluginRoot, "package.json"))
  const docsPackage = readJson(join(docsRoot, "package.json"))
  const docsVersion = docsPackage.dshHarmonyDocs?.devecoCli
  if (!docsVersion) fail("packages/harmony-docs/package.json 缺少 dshHarmonyDocs.devecoCli")

  for (const entry of ["dist", "skills"]) {
    cpSync(join(pluginRoot, entry), join(stagingRoot, entry), { recursive: true })
  }
  for (const entry of ["cordis.patch.yml", "README.md"]) {
    cpSync(join(pluginRoot, entry), join(stagingRoot, entry))
  }
  cpSync(join(repoRoot, "LICENSE"), join(stagingRoot, "LICENSE"))
  cpSync(join(repoRoot, "THIRD_PARTY_NOTICES.md"), join(stagingRoot, "THIRD_PARTY_NOTICES.md"))

  const stagedPackage = {
    ...pluginPackage,
    dependencies: {
      ...pluginPackage.dependencies,
      "@dsh-harmony/harmony-docs": docsPackage.version,
    },
    bundledDependencies: ["@dsh-harmony/harmony-docs"],
  }
  stagedPackage.files = [...new Set([...(stagedPackage.files ?? []), "LICENSE", "THIRD_PARTY_NOTICES.md"])]
  delete stagedPackage.devDependencies
  delete stagedPackage.scripts
  writeFileSync(join(stagingRoot, "package.json"), `${JSON.stringify(stagedPackage, null, 2)}\n`)

  const docsDestination = join(stagingRoot, "node_modules", "@dsh-harmony", "harmony-docs")
  cpSync(docsRoot, docsDestination, {
    recursive: true,
    filter(source) {
      const normalized = source.split("\\").join("/")
      if (normalized.includes("/node_modules")) return false
      return !normalized.endsWith("/.DS_Store")
    },
  })
  cpSync(join(repoRoot, "LICENSE"), join(docsDestination, "LICENSE"))
  return docsVersion
}

function pack(stagingRoot) {
  mkdirSync(releaseRoot, { recursive: true })
  rmSync(artifactPath, { force: true })
  rmSync(checksumPath, { force: true })
  const output = run("npm", ["pack", "--pack-destination", releaseRoot, "--json"], stagingRoot)
  const result = JSON.parse(output)
  const created = join(releaseRoot, result[0].filename)
  renameSync(created, artifactPath)
}

function verify(docsVersion) {
  const entries = run("tar", ["-tzf", artifactPath]).split("\n").filter(Boolean)
  const required = [
    "package/package.json",
    "package/LICENSE",
    "package/THIRD_PARTY_NOTICES.md",
    "package/cordis.patch.yml",
    "package/dist/index.js",
    "package/dist/client.js",
    "package/skills/harmony-device/SKILL.md",
    "package/skills/harmony-arkts/SKILL.md",
    `package/node_modules/@dsh-harmony/harmony-docs/deveco/${docsVersion}/manifest.json`,
    `package/node_modules/@dsh-harmony/harmony-docs/deveco/${docsVersion}/SKILL.md`,
    `package/node_modules/@dsh-harmony/harmony-docs/deveco/${docsVersion}/docs.zip`,
    `package/node_modules/@dsh-harmony/harmony-docs/deveco/${docsVersion}/index.zip`,
    `package/node_modules/@dsh-harmony/harmony-docs/deveco/${docsVersion}/src/resources/arkts-check.cjs`,
    "package/node_modules/@dsh-harmony/harmony-docs/THIRD_PARTY_LICENSES/deveco-cli-common-THIRD-PARTY-LICENSES.txt",
  ]
  const missing = required.filter((entry) => !entries.includes(entry))
  if (missing.length > 0) fail(`tarball 缺少必要文件：\n${missing.join("\n")}`)

  const manifest = readJson(join(docsRoot, "deveco", docsVersion, "manifest.json"))
  for (const [file, expected] of [
    ["docs.zip", manifest.docsZipSha256],
    ["index.zip", manifest.indexZipSha256],
  ]) {
    const actual = sha256File(join(docsRoot, "deveco", docsVersion, file))
    if (expected && actual !== expected) fail(`${file} 哈希与 manifest 不一致：${actual} != ${expected}`)
  }

  const bytes = readFileSync(artifactPath)
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  writeFileSync(checksumPath, `${sha256}  dsh-harmony.tgz\n`)
  return { bytes: bytes.length, sha256, files: entries.length }
}

function main() {
  for (const entry of ["dist/index.js", "dist/client.js", "dist/client/index.d.ts"]) {
    requireFile(join(pluginRoot, entry), entry)
  }
  const stagingRoot = mkdtempSync(join(tmpdir(), "dsh-harmony-package-"))
  try {
    const docsVersion = stagePackage(stagingRoot)
    pack(stagingRoot)
    const details = verify(docsVersion)
    console.log(JSON.stringify({
      ok: true,
      artifact: artifactPath,
      checksum: checksumPath,
      docsVersion,
      ...details,
    }, null, 2))
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true })
  }
}

main()
