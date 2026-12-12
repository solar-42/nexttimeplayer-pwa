export interface PrecacheEntry {
  url: string;
  revision: string | null;
}

// vite-plugin-pwa 会把 manifest.icons 自动注入 __WB_MANIFEST，与 globPatterns 扫描到的
// 同名图标重复；cache.addAll 对重复 URL 直接抛错，整个 SW 安装失败
export function dedupeManifest(entries: PrecacheEntry[]): PrecacheEntry[] {
  const seen = new Set<string>();
  const result: PrecacheEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.url)) continue;
    seen.add(entry.url);
    result.push(entry);
  }
  return result;
}
