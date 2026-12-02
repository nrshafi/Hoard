const EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json',
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  epub: 'application/epub+zip',
};

function startsWith(head: Uint8Array, bytes: number[], offset = 0): boolean {
  return bytes.every((b, i) => head[offset + i] === b);
}

/**
 * Magic bytes first (PDF, PNG, JPEG, GIF, WebP), then the extension of `fallbackName`,
 * else application/octet-stream. SVG, HTML and markdown are text types: callers must serve
 * them as downloads (Content-Disposition: attachment), never inline.
 */
export function sniffContentType(head: Uint8Array, fallbackName?: string): string {
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  const dot = fallbackName ? fallbackName.lastIndexOf('.') : -1;
  if (fallbackName && dot >= 0) {
    const ext = fallbackName.slice(dot + 1).toLowerCase();
    const type = EXT[ext];
    if (type) return type;
  }
  return 'application/octet-stream';
}
