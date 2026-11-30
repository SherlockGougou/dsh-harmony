#!/usr/bin/env node
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const docsRoot = join(repoRoot, "packages", "harmony-docs")
const assetsRoot = join(docsRoot, "deveco", "1.3.12")

function fail(message) {
  console.error(message)
  process.exit(1)
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

const manifest = JSON.parse(readFileSync(join(assetsRoot, "manifest.json"), "utf8"))
for (const [file, expected] of [
  ["docs.zip", manifest.docsZipSha256],
  ["index.zip", manifest.indexZipSha256],
]) {
  const path = join(assetsRoot, file)
  if (!existsSync(path)) fail(`缺少上游文档资产：${path}`)
  const actual = sha256(path)
  if (actual !== expected) fail(`${file} 哈希与 manifest 不一致：${actual} != ${expected}`)
}

const upstreamLicenses = join(docsRoot, "THIRD_PARTY_LICENSES", "deveco-cli-common-THIRD-PARTY-LICENSES.txt")
const upstreamText = readFileSync(upstreamLicenses, "utf8")
if (!upstreamText.includes("@deveco/deveco-cli-knowledgebase@1.3.12") || !upstreamText.includes("MIT")) {
  fail("上游 THIRD-PARTY-LICENSES 未记录 knowledgebase 的 MIT 许可")
}

const pack = spawnSync("npm", ["pack", "--dry-run", "--json"], {
  cwd: docsRoot,
  encoding: "utf8",
})
if (pack.error) throw pack.error
if (pack.status !== 0) {
  console.error(pack.stdout)
  console.error(pack.stderr)
  process.exit(pack.status ?? 1)
}
const packed = new Set(JSON.parse(pack.stdout)[0]?.files?.map((entry) => entry.path) ?? [])
for (const required of [
  "deveco/1.3.12/docs.zip",
  "deveco/1.3.12/index.zip",
  "deveco/1.3.12/manifest.json",
  "NOTICE",
  "THIRD_PARTY_LICENSES/deveco-cli-common-THIRD-PARTY-LICENSES.txt",
]) {
  if (!packed.has(required)) fail(`@dsh-harmony/harmony-docs npm 包缺少 ${required}`)
}

console.log("upstream license boundary: knowledgebase docs are included under the upstream MIT terms")
