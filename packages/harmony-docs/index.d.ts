export interface HarmonyDocsAssetFile {
  path: string
  bytes: number
  sha256: string
}

export interface HarmonyDocsCatalog {
  id: number
  name: string
  title: string
}

export interface HarmonyDocsManifest {
  schema: number
  devecoCliVersion: string
  docsVersion?: string
  syncedAt: string
  docsZip: string
  indexZip: string
  docsZipSha256: string
  indexZipSha256: string
  searchDbSha256: string
  documents: number
  segments: number
  catalogs: HarmonyDocsCatalog[]
  toolHelp?: Record<string, string>
  files: HarmonyDocsAssetFile[]
}

export declare const assetsRoot: string
export declare const devecoCliVersion: string
export declare const manifest: HarmonyDocsManifest
