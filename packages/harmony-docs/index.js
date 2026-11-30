import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const packageRoot = dirname(fileURLToPath(import.meta.url))
const packageJson = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"))
const assets = packageJson.dshHarmonyDocs?.assets
const devecoCliVersion = packageJson.dshHarmonyDocs?.devecoCli

if (!assets || !devecoCliVersion) {
  throw new Error("package.json 缺少 dshHarmonyDocs.assets 或 dshHarmonyDocs.devecoCli")
}

export const assetsRoot = join(packageRoot, assets)
export { devecoCliVersion }
export const manifest = JSON.parse(readFileSync(join(assetsRoot, "manifest.json"), "utf8"))
