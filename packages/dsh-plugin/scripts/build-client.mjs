import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, "..")
const bodyPath = resolve(packageRoot, "dist", ".client-body.cjs")
const clientPath = resolve(packageRoot, "dist", "client.js")

await mkdir(resolve(packageRoot, "dist"), { recursive: true })
await build({
  entryPoints: [resolve(packageRoot, "src/client/index.ts")],
  bundle: true,
  platform: "browser",
  format: "cjs",
  target: "es2022",
  external: ["react"],
  outfile: bodyPath,
  logLevel: "warning",
})

const body = await readFile(bodyPath, "utf8")
const wrapped = `window.__ModuleLoader__.load({
  id: "@dsh-harmony/dsh-plugin",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
${body}
    return module.exports;
  },
});
`
await writeFile(clientPath, wrapped)
await rm(bodyPath, { force: true })
console.log(`client bundle: ${clientPath}`)
