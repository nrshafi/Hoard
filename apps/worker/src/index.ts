export { indexFile, reindexNotesCiting, type IndexFileOptions, type IndexFileResult } from './indexer/indexFile.ts';
export { indexVault, type IndexVaultOptions, type IndexVaultResult } from './indexer/indexVault.ts';
export {
  createRenderContext,
  createRenderEnv,
  resolveLocatorPageIndex,
  type RenderEnv,
  type RenderScope,
} from './indexer/resolvers.ts';
export { audienceViewerFor, loadViewerById } from './indexer/viewers.ts';
export { createVaultFileResolver, type VaultFileResolver } from './indexer/vaultFiles.ts';
export { watchVault, type WatchHandle, type WatchVaultOptions } from './indexer/watch.ts';
export { extractPdfText, type ExtractedPdf } from './library/extractText.ts';
export { importPdf, type ImportPdfOptions, type ImportPdfResult } from './library/importPdf.ts';
export { seed, type SeedResult } from './seed/index.ts';
export {
  findOwnerUser,
  findUserIdByEmail,
  openWorkerContext,
  resolveBaseUrl,
  resolveDefaultOwnerId,
  type WorkerContext,
} from './context.ts';
