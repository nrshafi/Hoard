/** Minimal structural view of mdast nodes (avoids a direct dependency on @types/mdast). */
export interface MNode {
  type: string;
  value?: string;
  depth?: number;
  alt?: string;
  url?: string;
  children?: MNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: Record<string, unknown>;
  [key: string]: unknown;
}
