import { defaultSchema } from 'rehype-sanitize';
import type { Options } from 'rehype-sanitize';

type AttrDef = string | [string, ...Array<string | number | boolean | RegExp>];

const base = defaultSchema.attributes ?? {};

/** Replace the `className` entry of a tag with one that also allows `extra` class names. */
function withClasses(tag: string, extra: string[]): AttrDef[] {
  const existing = (base[tag] ?? []) as AttrDef[];
  const classes: string[] = [];
  const rest: AttrDef[] = [];
  for (const def of existing) {
    if (Array.isArray(def) && def[0] === 'className') classes.push(...(def.slice(1) as string[]));
    else rest.push(def);
  }
  return [...rest, ['className', ...classes, ...extra]];
}

/**
 * GitHub-style schema plus exactly what the renderer emits: the wikilink/cite/embed classes and their data-*
 * attributes. Heading ids are NOT prefixed (so `[[Note#Heading]]` hrefs work); `name` and the aria id references keep
 * clobber protection. Raw HTML never reaches this point (remark-rehype drops it), this is the second line of defence.
 */
export const hoardSchema: Options = {
  ...defaultSchema,
  clobber: ['ariaDescribedBy', 'ariaLabelledBy', 'name'],
  attributes: {
    ...base,
    a: [
      ...(withClasses('a', ['wikilink', 'cite', 'cite-missing']) as never[]),
      'dataExists',
      'dataCitekey',
      'dataAnchor',
      'dataQuote',
      'title',
    ],
    span: [['className', 'cite-group']],
    img: [...((withClasses('img', ['embed']) as never[])), 'title'],
  },
};
