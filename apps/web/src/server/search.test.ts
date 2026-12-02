import { describe, expect, test } from 'bun:test';
import { SNIPPET_END, SNIPPET_START } from '@hoard/db';
import { escapeHtml, formatSearchSnippet } from './search-core';

describe('escapeHtml and formatSearchSnippet', () => {
  test('escapes dangerous HTML before converting snippet markers to <mark>', () => {
    const raw = `Before <script>alert("xss")</script> & ${SNIPPET_START}matched <tag>${SNIPPET_END} after 'quote'`;
    const html = formatSearchSnippet(raw);
    expect(html).toBe(
      'Before &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; <mark>matched &lt;tag&gt;</mark> after &#39;quote&#39;',
    );
    expect(html).not.toContain('<script>');
  });

  test('escapeHtml escapes all five unsafe characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});
