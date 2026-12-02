import type { Locator } from './citations';

export interface CitationLabelInput {
  authors: string[];
  year?: number | null;
  pageLabel?: string | null;
  paragraph?: number | null;
  locator?: Locator;
}

function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

/** "Kahneman 2011, p. 142, ¶3"; 2 authors "A & B", 3+ "A et al." */
export function formatCitationLabel(input: CitationLabelInput): string {
  const names = input.authors.map(surname).filter(Boolean);
  let author = '';
  if (names.length === 1) author = names[0]!;
  else if (names.length === 2) author = `${names[0]} & ${names[1]}`;
  else if (names.length > 2) author = `${names[0]} et al.`;
  const head = [author, input.year != null ? String(input.year) : ''].filter(Boolean).join(' ');
  const parts = head ? [head] : [];
  // an explicit locator from the citation wins over the anchor's page label
  if (input.locator) parts.push(`${input.locator.label}. ${input.locator.value}`);
  else if (input.pageLabel) parts.push(`p. ${input.pageLabel}`);
  if (input.paragraph != null) parts.push(`¶${input.paragraph}`);
  return parts.join(', ');
}
