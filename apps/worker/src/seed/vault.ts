import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const out = new Uint8Array(12 + len);
  const view = new DataView(out.buffer);
  view.setUint32(0, len, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + len));
  view.setUint32(8 + len, crc, false);
  return out;
}

/** Generate a deterministic small 160x90 RGBA PNG diagram for vault embed testing. */
export function generateSampleDiagramPng(): Uint8Array {
  const width = 160;
  const height = 90;
  const raw = new Uint8Array(height * (1 + width * 4));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      // Warm cream background with a slate border and three archival blocks
      const isBorder = x < 2 || x >= width - 2 || y < 2 || y >= height - 2;
      const inLeftBox = x >= 14 && x <= 54 && y >= 22 && y <= 68;
      const inMidBox = x >= 66 && x <= 106 && y >= 22 && y <= 68;
      const inRightBox = x >= 118 && x <= 148 && y >= 22 && y <= 68;
      const inConnector = y >= 43 && y <= 46 && ((x > 54 && x < 66) || (x > 106 && x < 118));

      let r = 247;
      let g = 244;
      let b = 236;
      if (isBorder || inConnector) {
        r = 72;
        g = 86;
        b = 98;
      } else if (inLeftBox) {
        r = 58;
        g = 110;
        b = 135;
      } else if (inMidBox) {
        r = 164;
        g = 104;
        b = 54;
      } else if (inRightBox) {
        r = 86;
        g = 128;
        b = 88;
      }
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = new Uint8Array(deflateSync(raw));
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = pngChunk('IHDR', ihdr);
  const idatChunk = pngChunk('IDAT', compressed);
  const iendChunk = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let offset = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export const SEED_NOTES: Record<string, string> = {
  'notes/commonplace-books.md': `---
title: Commonplace Books and Provenance
type: note
visibility: family
tags:
  - archive
  - methodology
aliases:
  - Commonplace Books
---

# Commonplace Books and Provenance

A durable archive links personal reflection back to exact passages in books. As argued in [[works/the-art-of-the-personal-archive]], provenance is what turns scattered excerpts into lasting evidence [@vance-archive#k3m9p2].

Even the front matter explains why printed page labels matter when citing older volumes [@vance-archive, p. iv]. For general background see [@vance-archive] and [[Marginalia and Memory]].

## Architecture Sketch

![[assets/archive-diagram.png]]

## Open Questions

- Compare [[Clara Vance|Vance's method]] with [[Unwritten Essay]] when drafting the next index review.
`,

  'notes/marginalia-and-memory.md': `---
title: Marginalia and Memory
type: note
visibility: family
tags:
  - reading
  - marginalia
---

# Marginalia and Memory

Pencil annotations form an ongoing conversation with the text [@vance-archive#m7q4x9].

See also [[notes/commonplace-books|Commonplace Books]] and the full treatise entry at [[works/the-art-of-the-personal-archive]]. On provenance in chapter three, compare [@vance-archive, p. 12].
`,

  'notes/private-reading-log.md': `---
title: Private Reading Log
type: note
visibility: private
tags:
  - reading-log
  - correspondence
---

# Private Reading Log

Spent the evening reading [[works/letters-from-a-quiet-study]]. One line stands out for private reflection [@pendelton-letters#r2v8n5].

Also noted the winter opening in [@pendelton-letters, p. 3] and recorded thoughts in [[2026-12-01]].
`,

  'notes/rabindranath-tagore.md': `---
title: রবীন্দ্রনাথ ঠাকুর ও শান্তিনিকেতন
type: note
visibility: users
tags:
  - বাংলা
  - সাহিত্য
aliases:
  - শান্তিনিকেতন
---

# রবীন্দ্রনাথ ঠাকুর ও শান্তিনিকেতন

রবীন্দ্রনাথ ঠাকুরের গীতাঞ্জলি ও শান্তিনিকেতনের চিঠিপত্র ব্যক্তিগত সংগ্রহশালায় এক বিশেষ স্থান অধিকার করে আছে। মানুষ ও প্রকৃতির সম্পর্ক নিয়ে তাঁর ভাবনা আজও প্রাসঙ্গিক।

## জীবনী ও প্রসঙ্গ

আরও দেখুন [[people/rabindranath-tagore|রবীন্দ্রনাথ ঠাকুর]] এবং [[Commonplace Books|সংগ্রহশালা পদ্ধতি]]।
`,

  'people/clara-vance.md': `---
title: Clara Vance
type: note
visibility: family
tags:
  - author
aliases:
  - Vance
---

# Clara Vance

Archivist and essayist, author of [[works/the-art-of-the-personal-archive]] [@vance-archive].
`,

  'people/rabindranath-tagore.md': `---
title: Rabindranath Tagore
type: note
visibility: users
tags:
  - author
  - বাংলা
aliases:
  - রবীন্দ্রনাথ ঠাকুর
  - Tagore
---

# Rabindranath Tagore (রবীন্দ্রনাথ ঠাকুর)

Poet, essayist, and founder of Santiniketan. Notes in Bangla: [[notes/rabindranath-tagore]].
`,

  'works/the-art-of-the-personal-archive.md': `---
title: The Art of the Personal Archive
type: note
visibility: family
tags:
  - book
  - archive
---

# The Art of the Personal Archive

Treatise by [[Clara Vance]] [@vance-archive].

- Preface note on private libraries: [@vance-archive, p. ii]
- Core thesis on provenance: [@vance-archive#k3m9p2]
- On marginalia as a second memory: [@vance-archive#m7q4x9]
`,

  'works/letters-from-a-quiet-study.md': `---
title: Letters from a Quiet Study
type: note
visibility: private
tags:
  - book
  - private
---

# Letters from a Quiet Study

Private correspondence volume by Arthur Pendelton [@pendelton-letters].

Key passage from the third letter: [@pendelton-letters#r2v8n5].
`,

  'journal/2026-12-01.md': `---
title: 2026-12-01 Study Notes
type: journal
date: "2026-12-01"
visibility: private
tags:
  - journal
---

# December 1, 2026

Reviewed [[notes/commonplace-books]] and added new entries to [[notes/private-reading-log]]. Re-read the opening chapter of [@vance-archive, p. 1].
`,

  'posts/why-keep-a-personal-archive.md': `---
title: Why Keep a Personal Archive
type: post
date: "2026-11-28"
visibility: family
tags:
  - essay
  - archive
---

# Why Keep a Personal Archive

A personal archive is a quiet counter-weight to disposable feeds. As [[Clara Vance]] observes, keeping the chain of provenance intact is the whole point of the exercise [@vance-archive#k3m9p2].

![[assets/archive-diagram.png]]

Next up: [[Marginalia and Memory]], plus a planned index in [[Future Reading List]].
`,
};

/**
 * Create `path` only when nothing is there yet ('wx' = exclusive create). Existing files are never touched, so
 * re-seeding cannot revert edits made in the vault. Returns whether the file was created.
 */
async function writeIfMissing(path: string, data: Uint8Array | string): Promise<boolean> {
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, data, { flag: 'wx' });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  }
}

export async function writeSampleVault(vaultDir: string): Promise<{ filesWritten: number; totalNotes: number }> {
  let filesWritten = 0;
  const pngPath = join(vaultDir, 'assets', 'archive-diagram.png');
  if (await writeIfMissing(pngPath, generateSampleDiagramPng())) {
    filesWritten++;
  }

  for (const [relPath, content] of Object.entries(SEED_NOTES)) {
    const fullPath = join(vaultDir, relPath);
    if (await writeIfMissing(fullPath, content)) {
      filesWritten++;
    }
  }

  return { filesWritten, totalNotes: Object.keys(SEED_NOTES).length };
}
