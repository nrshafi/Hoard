/** Lowercase, keep unicode letters/marks/numbers (Bangla survives), other runs -> '-', trim dashes. */
export function slugify(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}
