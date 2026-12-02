const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** 6 chars [a-z0-9]. Pass `random` (returning [0,1)) for deterministic ids in tests. */
export function newAnchorId(random?: () => number): string {
  let out = '';
  if (random) {
    for (let i = 0; i < 6; i++) out += ALPHABET[Math.min(35, Math.floor(random() * 36))];
    return out;
  }
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  for (const b of bytes) out += ALPHABET[b % 36];
  return out;
}
