export interface SecurityHeadersOptions {
  /** Relax directives for Vite HMR / React Refresh. Defaults to `NODE_ENV !== 'production'`. */
  isDev?: boolean;
  /** Per-request nonce for inline scripts (theme script, TanStack Start hydration payload). Prod only. */
  nonce?: string;
}

function defaultIsDev(): boolean {
  return typeof process !== 'undefined' && process.env.NODE_ENV !== 'production';
}

/** Random, URL-safe, base64 nonce (128 bits). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Content-Security-Policy for HTML responses.
 *
 * - Production: scripts only from 'self' plus the per-request nonce (inline scripts carry it);
 *   `'wasm-unsafe-eval'` lets pdf.js instantiate its wasm decoders without allowing JS eval.
 * - Development: Vite HMR and React Refresh need inline scripts, eval and a websocket.
 * - Styles allow 'unsafe-inline': React/Radix emit style attributes during SSR, which nonces cannot cover.
 * - `worker-src 'self' blob:` is for the pdf.js worker.
 */
export function buildCsp(options: SecurityHeadersOptions = {}): string {
  const isDev = options.isDev ?? defaultIsDev();
  const { nonce } = options;

  const directives = [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  if (isDev) {
    directives.push("script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'");
    directives.push("connect-src 'self' ws://localhost:* ws://127.0.0.1:*");
  } else if (nonce) {
    directives.push(`script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`);
    directives.push("connect-src 'self'");
  } else {
    // No nonce available: no inline scripts at all.
    directives.push("script-src 'self' 'wasm-unsafe-eval'");
    directives.push("connect-src 'self'");
  }

  return directives.join('; ');
}

/** Baseline headers that do not depend on the per-request nonce. */
export function getBaselineHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

export function getSecurityHeaders(options: SecurityHeadersOptions = {}): Record<string, string> {
  return {
    'Content-Security-Policy': buildCsp(options),
    ...getBaselineHeaders(),
  };
}
