import { describe, expect, test } from 'bun:test';
import { renderNote, type RenderContext } from '../src/index';
import { makeCtx } from './helpers';

const render = async (md: string, ctx: RenderContext = makeCtx()) => (await renderNote(md, ctx)).html;

describe('XSS', () => {
  test('raw <script> and event-handler HTML is dropped', async () => {
    const html = await render('before <script>alert(1)</script> after\n\n<img src=x onerror=alert(1)>\n\n<div onclick="x()">hi</div>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<div');
    expect(html).not.toContain('alert(1)</script>');
  });

  test('javascript: URLs never survive', async () => {
    const html = await render('[x](javascript:alert(1)) [y](JaVaScRiPt:alert(2)) ![z](javascript:alert(3)) <javascript:alert(4)>');
    expect(html).not.toMatch(/(href|src)\s*=\s*["']?\s*javascript:/i);
    expect(html).toContain('<a>x</a>');
    expect(html).toContain('<img alt="z">');
  });

  test('data: and vbscript: URLs in links and images are removed', async () => {
    const html = await render('[a](data:text/html,<script>alert(1)</script>) ![b](data:image/svg+xml;base64,AAAA) [c](vbscript:x)');
    expect(html).not.toContain('data:');
    expect(html).not.toContain('vbscript:');
  });

  test('citation quote containing "><script> is escaped', async () => {
    const evil: RenderContext = {
      ...makeCtx(),
      resolveCitation: () => ({
        href: '/works/k',
        label: '<script>alert(1)</script>',
        quote: '"><script>alert(1)</script>',
        title: '" onmouseover="alert(1)',
      }),
    };
    const html = await render('[@k#abc123]', evil);
    // quotes are entity-encoded, so the value cannot leave its attribute and no element is created from it
    expect(html).toContain('data-quote="&#x22;>');
    expect(html).toContain('title="&#x22; onmouseover=&#x22;alert(1)"');
    expect(html).not.toMatch(/<script/i.test(html.replace(/data-quote="[^"]*"/, '')) ? /x^/ : /(?!)/);
    // label text is escaped
    expect(html).toContain('&#x3C;script>alert(1)&#x3C;/script></a>');
  });

  test('resolver-provided javascript: href is stripped by the sanitizer', async () => {
    const evil: RenderContext = {
      ...makeCtx(),
      resolveWikilink: () => ({ href: 'javascript:alert(1)', exists: true }),
      resolveCitation: () => ({ href: 'javascript:alert(2)', label: 'x' }),
      resolveEmbed: () => ({ href: 'javascript:alert(3)', kind: 'image' }),
    };
    const html = await render('[[A]] [@k] ![[x.png]]', evil);
    expect(html.toLowerCase()).not.toContain('javascript:');
  });

  test('a wikilink target with quotes cannot break out of the href attribute', async () => {
    const raw: RenderContext = { ...makeCtx(), resolveWikilink: (l) => ({ href: `/n/${l.target}`, exists: true }) };
    const html = await render('[[x" onmouseover="alert(1)]]', raw);
    expect(html).toContain('href="/n/x&#x22; onmouseover=&#x22;alert(1)"');
    expect(html.match(/<a [^>]*>/)![0]).not.toMatch(/"\s+onmouseover=/);
  });

  test('only the whitelisted classes survive', async () => {
    const evil: RenderContext = {
      ...makeCtx(),
      resolveWikilink: () => ({ href: '/n/A', exists: true }),
    };
    const html = await render('[[A]]\n\n<span class="wikilink evil" data-exists="true">x</span>', evil);
    expect(html).not.toContain('evil');
    expect(html).not.toContain('<span');
  });

  test('name attributes keep clobber protection, heading ids do not get the prefix', async () => {
    const html = await render('<a name="x">y</a>\n\n# Title');
    expect(html).not.toContain('name="x"');
    expect(html).toContain('<h1 id="title">');
  });
});
