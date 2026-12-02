import { describe, expect, test } from 'bun:test';
import { parseNote } from '../src/index';

describe('parseNote', () => {
  test('frontmatter, body, title precedence', () => {
    const src = '---\ntitle: From FM\ntags: [a, b]\naliases: Solo\ntype: post\nvisibility: family\ndate: 2024-05-01\nowner: me@x.test\ncustom: 3\n---\n# H1 Title\n\nbody';
    const n = parseNote(src, { fallbackTitle: 'file' });
    expect(n.frontmatter).toEqual({
      title: 'From FM', tags: ['a', 'b'], aliases: ['Solo'], type: 'post', visibility: 'family', date: '2024-05-01', owner: 'me@x.test', custom: 3,
    });
    expect(n.title).toBe('From FM');
    expect(n.body).toBe('# H1 Title\n\nbody');
    expect(n.frontmatterError).toBeUndefined();

    expect(parseNote('# H1 Title\n\ntext', { fallbackTitle: 'file' }).title).toBe('H1 Title');
    expect(parseNote('just text', { fallbackTitle: 'file' }).title).toBe('file');
    expect(parseNote('just text').title).toBe('Untitled');
    expect(parseNote('## only h2', { fallbackTitle: 'file' }).title).toBe('file');
  });

  test('invalid enum values are dropped, CRLF and BOM are handled', () => {
    const n = parseNote('﻿---\r\ntype: weird\r\nvisibility: public\r\n---\r\nhello [[A]]');
    expect(n.frontmatter).toEqual({});
    expect(n.body).toBe('hello [[A]]');
    expect(n.links[0]).toMatchObject({ start: 6, end: 11, raw: '[[A]]' });
  });

  test('bad YAML never throws: empty frontmatter plus frontmatterError', () => {
    const n = parseNote('---\ntitle: [unclosed\n  : : :\n---\nbody text', { fallbackTitle: 'f' });
    expect(n.frontmatter).toEqual({});
    expect(n.frontmatterError).toBeTruthy();
    expect(n.body).toBe('body text');
    expect(n.title).toBe('f');
  });

  test('non-mapping frontmatter and empty frontmatter', () => {
    expect(parseNote('---\n- a\n- b\n---\nx').frontmatterError).toBeTruthy();
    const empty = parseNote('---\n---\nx');
    expect(empty.frontmatter).toEqual({});
    expect(empty.frontmatterError).toBeUndefined();
    expect(empty.body).toBe('x');
  });

  test('link and citation positions are relative to body', () => {
    const body = 'Intro [[Note#Head|alias]] and ![[x.png]] cite [see @k#abc123, p. 4; @j].\n';
    const n = parseNote(`---\ntitle: t\n---\n${body}`);
    expect(n.body).toBe(body);
    expect(n.links.map((l) => body.slice(l.start, l.end))).toEqual(['[[Note#Head|alias]]', '![[x.png]]']);
    expect(n.links[0]).toMatchObject({ target: 'Note', heading: 'Head', alias: 'alias', embed: false });
    expect(n.links[1]).toMatchObject({ target: 'x.png', embed: true });
    expect(n.citations).toHaveLength(1);
    const c = n.citations[0]!;
    expect(body.slice(c.start, c.end)).toBe('[see @k#abc123, p. 4; @j]');
    expect(c.raw).toBe('[see @k#abc123, p. 4; @j]');
    expect(c.items.map((i) => i.citekey)).toEqual(['k', 'j']);
  });

  test('positions stay exact in lists, tables (escaped pipe), headings and after earlier markup', () => {
    const body = '# Head [[H]]\n\n- item **bold** [[L]]\n  continued [@k]\n\n| a | b |\n| - | - |\n| [[T\\|alias]] | [@j] |\n';
    const n = parseNote(body);
    const slices = n.links.map((l) => body.slice(l.start, l.end));
    expect(slices).toEqual(['[[H]]', '[[L]]', '[[T\\|alias]]']);
    expect(n.links[2]).toMatchObject({ target: 'T', alias: 'alias' });
    expect(n.links[2]!.raw).toBe('[[T\\|alias]]');
    expect(n.citations.map((c) => body.slice(c.start, c.end))).toEqual(['[@k]', '[@j]']);
  });

  test('links and citations in code are ignored', () => {
    const n = parseNote('`[[A]]` ```\n[[B]]\n``` [[C]]'.replace('```\n[[B]]\n```', '\n```\n[[B]] [@x]\n```\n'));
    expect(n.links.map((l) => l.target)).toEqual(['C']);
    expect(n.citations).toEqual([]);
  });

  test('headings with ids from core slugify', () => {
    const n = parseNote('# Heuristics and Biases!\n## রবীন্দ্রনাথ ঠাকুর\n### See [[A|alias]] and `code`\n#### Dup\n#### Dup');
    expect(n.headings).toEqual([
      { depth: 1, text: 'Heuristics and Biases!', id: 'heuristics-and-biases' },
      { depth: 2, text: 'রবীন্দ্রনাথ ঠাকুর', id: 'রবীন্দ্রনাথ-ঠাকুর' },
      { depth: 3, text: 'See alias and code', id: 'see-alias-and-code' },
      { depth: 4, text: 'Dup', id: 'dup' },
      { depth: 4, text: 'Dup', id: 'dup-1' },
    ]);
  });

  test('FTS text: plain, no markup, no frontmatter; wikilink -> alias/target, citation -> citekeys', () => {
    const n = parseNote(
      '---\ntitle: Secret FM\n---\n# Title\n\nSome **bold** and *em* with [[Target|alias]], [[Other]], [@k, p. 4; @j] and a [link](http://x.test).\n\n- one\n- two\n\n```\ncode line\n```\n\n| a | b |\n| - | - |\n| c | d |\n',
    );
    expect(n.text).not.toContain('Secret FM');
    expect(n.text).not.toContain('**');
    expect(n.text).not.toContain('[[');
    expect(n.text).not.toContain('http://x.test');
    expect(n.text).toContain('Some bold and em with alias, Other, k j and a link.');
    expect(n.text).toContain('Title');
    expect(n.text).toContain('one\ntwo');
    expect(n.text).toContain('code line');
    expect(n.text).toContain('a b\nc d');
  });

  test('empty and whitespace-only input', () => {
    expect(parseNote('')).toMatchObject({ body: '', links: [], citations: [], headings: [], text: '', title: 'Untitled' });
    expect(parseNote('\n\n  \n').text).toBe('');
  });

  test('a wikilink split across inline nodes is not matched, unterminated ones are ignored', () => {
    expect(parseNote('[[a *b* c]] and [[open').links).toEqual([]);
  });

  test('is synchronous', () => {
    const r = parseNote('x');
    expect(r instanceof Promise).toBe(false);
  });
});
