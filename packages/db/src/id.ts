const ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';

/** nanoid-style url-safe random id. */
export function newId(size = 21): string {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let id = '';
  for (const b of bytes) id += ALPHABET[b & 63];
  return id;
}

const SHORT = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** 6-char [a-z0-9] id, same alphabet as core's newAnchorId. */
export function newShortId(size = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let id = '';
  for (const b of bytes) id += SHORT[b % SHORT.length];
  return id;
}
