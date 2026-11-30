#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, "..")
const manifestPath = resolve(root, "upstream", "manifest.json")
const packages = [
  "@deveco/deveco-code",
  "@deveco/deveco-cli",
  "@deepseek-ai/dsh",
  "@deepseek-ai/dsh-tools",
]

async function npmVersion(name) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(name)}`
  const response = await fetch(url, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const data = await response.json()
  const versions = Object.keys(data.versions ?? {})
  const stable = versions.filter((version) => !semverParts(version)?.prerelease).sort(compareVersion).at(-1)
  const prerelease = versions.filter((version) => semverParts(version)?.prerelease).sort(compareVersion).at(-1)
  return { tags: data["dist-tags"] ?? {}, stable, prerelease, versions }
}

function semverParts(version) {
  const match = String(version).match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/)
  if (!match) return undefined
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
  }
}

function compareVersion(a, b) {
  const left = semverParts(a)
  const right = semverParts(b)
  if (!left || !right) return 0
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] - right[key]
  }
  if (!left.prerelease && right.prerelease) return 1
  if (left.prerelease && !right.prerelease) return -1
  if (left.prerelease && right.prerelease) {
    const leftParts = left.prerelease.split(".")
    const rightParts = right.prerelease.split(".")
    for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
      const leftPart = leftParts[index]
      const rightPart = rightParts[index]
      if (leftPart === undefined) return -1
      if (rightPart === undefined) return 1
      const leftNumber = /^\d+$/.test(leftPart) ? Number(leftPart) : undefined
      const rightNumber = /^\d+$/.test(rightPart) ? Number(rightPart) : undefined
      if (leftNumber !== undefined && rightNumber !== undefined) {
        if (leftNumber !== rightNumber) return leftNumber - rightNumber
      } else if (leftPart !== rightPart) {
        return leftPart < rightPart ? -1 : 1
      }
    }
  }
  return 0
}

async function main() {
  const write = process.argv.includes("--write")
  const json = process.argv.includes("--json")
  const allowPrerelease = process.argv.includes("--prerelease")
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
  const report = { checkedAt: new Date().toISOString(), packages: {}, errors: [] }

  for (const name of packages) {
    try {
      const versions = await npmVersion(name)
      const current = manifest.packages?.[name]
      const stableUpdate = Boolean(versions.stable && (!current || compareVersion(versions.stable, current) > 0))
      const prereleaseUpdate = Boolean(
        versions.prerelease && (!current || compareVersion(versions.prerelease, current) > 0),
      )
      const candidate = stableUpdate
        ? versions.stable
        : allowPrerelease && prereleaseUpdate
          ? versions.prerelease
          : (versions.stable ?? versions.prerelease)
      report.packages[name] = {
        current,
        latestStable: versions.stable,
        latestPrerelease: versions.prerelease,
        tags: versions.tags,
        candidate,
        update: stableUpdate || (allowPrerelease && prereleaseUpdate),
      }
    } catch (error) {
      report.errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(`checkedAt: ${report.checkedAt}`)
    for (const [name, item] of Object.entries(report.packages)) {
      const flag = item.update ? "update available" : "pinned"
      console.log(
        `${name}\t${item.current ?? "unpinned"}\tstable=${item.latestStable ?? "-"}\tprerelease=${item.latestPrerelease ?? "-"}\t${flag}`,
      )
    }
    if (report.errors.length) {
      console.log("errors:")
      for (const error of report.errors) console.log(`  - ${error}`)
    }
  }

  if (write) {
    for (const [name, item] of Object.entries(report.packages)) {
      if (item.update && item.candidate) manifest.packages[name] = item.candidate
    }
    manifest.checkedAt = report.checkedAt.slice(0, 10)
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    console.log(`updated ${manifestPath}`)
  }

  if (report.errors.length) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
