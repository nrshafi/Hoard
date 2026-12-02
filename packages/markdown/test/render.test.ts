import { describe, expect, test } from 'bun:test';
import { renderNote } from '../src/index';
import { makeCtx } from './helpers';

const render = async (md: string, ctx = makeCtx()) => (await renderNote(md, ctx)).html;

const WL_A = '<a class="wikilink" href="/n/A" data-exists="true">A</a>';
const WL_ALIAS = '<a class="wikilink" href="/n/A" data-exists="true">b</a>';
const IMG = '<img class="embed" src="/f/vault/x.png" alt="x.png">';
const CITE_K = '<span class="cite-group"><a class="cite" href="/works/k" data-citekey="k">Label k</a></span>';
const CITE_K_P = '<span class="cite-group"><a class="cite" href="/works/k" data-citekey="k">Label k, p. 4</a></span>';
const CITE_MULTI =
  '<span class="cite-group">see <a class="cite" href="/read/k?a=abc123" data-citekey="k" data-anchor="abc123" data-quote="quote of abc123" title="quote of abc123">Label k</a>; ' +
  '<a class="cite" href="/works/j" data-citekey="j">Label j</a></span>';

describe('wikilinks and citations render in every block context', () => {
  const inline = '[[A]] [[A|b]] ![[x.png]] [@k] [@k, p. 4] [see @k#abc123; @j]';
  const expectedInline = `${WL_A} ${WL_ALIAS} ${IMG} ${CITE_K} ${CITE_K_P} ${CITE_MULTI}`;

  test('paragraph', async () => {
    expect(await render(inline)).toBe(`<p>${expectedInline}</p>`);
  });

  test('list item', async () => {
    const html = await render(`- ${inline}\n- plain`);
    expect(html).toContain(`<li>${expectedInline}</li>`);
  });

  test('heading (and the heading id is the slug of its visible text)', async () => {
    const html = await render('## See [[A|b]] and [@k]');
    expect(html).toContain(`<h2 id="see-b-and-k">See ${WL_ALIAS} and ${CITE_K}</h2>`);
  });

  test('table cell (pipe escaped as GFM requires)', async () => {
    const html = await render('| col | col2 |\n| --- | --- |\n| [[A]] | [[A\\|b]] |\n| [@k, p. 4] | ![[x.png]] |');
    expect(html).toContain(`<td>${WL_A}</td>`);
    expect(html).toContain(`<td>${WL_ALIAS}</td>`);
    expect(html).toContain(`<td>${CITE_K_P}</td>`);
    expect(html).toContain(`<td>${IMG}</td>`);
  });

  test('blockquote, emphasis neighbours and punctuation', async () => {
    const html = await render('> *x* [[A]], then [@k].');
    expect(html).toContain(`<em>x</em> ${WL_A}, then ${CITE_K}.`);
  });

  test('missing notes and citekeys are marked', async () => {
    const html = await render('[[Nope]] [@zzz]');
    expect(html).toContain('<a class="wikilink" href="/n/Nope" data-exists="false">Nope</a>');
    expect(html).toContain('<a class="cite cite-missing" href="/works/zzz" data-citekey="zzz">zzz</a>');
  });

  test('heading links get the slug fragment', async () => {
    const html = await render('[[A#Some Heading]] [[A#Some Heading|x]]');
    expect(html).toContain('<a class="wikilink" href="/n/A#some-heading" data-exists="true">A</a>');
    expect(html).toContain('href="/n/A#some-heading" data-exists="true">x</a>');
  });

  test('Bangla wikilink targets survive', async () => {
    const html = await render('[[রবীন্দ্রনাথ ঠাকুর]]', makeCtx({ exists: ['রবীন্দ্রনাথ ঠাকুর'] }));
    expect(html).toContain('data-exists="true">রবীন্দ্রনাথ ঠাকুর</a>');
  });

  test('non-image embeds become wikilink anchors; unresolved embeds too', async () => {
    const html = await render('![[paper.pdf]] ![[ghost.xyz]]');
    expect(html).toContain('<a class="wikilink" href="/f/vault/paper.pdf" data-exists="true">paper.pdf</a>');
    expect(html).toContain('<a class="wikilink" href="/n/ghost.xyz" data-exists="false">ghost.xyz</a>');
  });

  test('prefix and suffix text are kept around the cite anchor', async () => {
    const html = await render('[see @k, p. 4, emphasis added]');
    expect(html).toContain('see <a class="cite" href="/works/k" data-citekey="k">Label k, p. 4</a>, emphasis added');
  });

  test('markdown links containing brackets are left alone', async () => {
    const html = await render('[a [[A]] b](http://x.test) and [foo](@bar)');
    expect(html).toContain('<a href="http://x.test">a [[A]] b</a>');
    expect(html).toContain('<a href="@bar">foo</a>');
  });

  test('a reference definition with the same label does not break wikilinks', async () => {
    const html = await render('[A]: http://x.test\n\nsee [[A]] and [@k]');
    expect(html).toContain(`see ${WL_A} and ${CITE_K}`);
  });
});

describe('code stays literal', () => {
  test('inline code and fenced code', async () => {
    const md = 'a `[[A]]` b `[@k]`\n\n```\n[[A]] [@k] ![[x.png]]\n```\n\n    [[A]] indented';
    const r = await renderNote(md, makeCtx());
    expect(r.html).toContain('<code>[[A]]</code>');
    expect(r.html).toContain('<code>[@k]</code>');
    expect(r.html).toContain('<pre><code>[[A]] [@k] ![[x.png]]\n</code></pre>');
    expect(r.html).toContain('<pre><code>[[A]] indented\n</code></pre>');
    expect(r.html).not.toContain('class="wikilink"');
    expect(r.html).not.toContain('class="cite');
    expect(r.links).toEqual([]);
    expect(r.citations).toEqual([]);
  });
});

describe('headings', () => {
  test('ids use core slugify (Bangla kept), duplicates get a suffix, no clobber prefix', async () => {
    const r = await renderNote('# Heuristics and Biases!\n\n## রবীন্দ্রনাথ ঠাকুর\n\n## Same\n\n## Same', makeCtx());
    expect(r.html).toContain('<h1 id="heuristics-and-biases">');
    expect(r.html).toContain('<h2 id="রবীন্দ্রনাথ-ঠাকুর">');
    expect(r.html).toContain('<h2 id="same">');
    expect(r.html).toContain('<h2 id="same-1">');
    expect(r.html).not.toContain('user-content-');
  });
});

describe('footnotes and other GFM still work', () => {
  test('footnote, task list, strikethrough, autolink', async () => {
    const html = await render('Text[^1] ~~gone~~ https://example.com\n\n- [x] done\n\n[^1]: note');
    expect(html).toContain('<sup>');
    expect(html).toContain('<del>gone</del>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('id="user-content-fn-1"');
  });
});
