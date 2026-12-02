import { PDFDocument, PDFName, StandardFonts, type PDFFont } from 'pdf-lib';

export interface SeedBookSpec {
  filename: string;
  citekey: string;
  title: string;
  author: string;
  year: number;
  editionLabel: string;
  visibility: 'family' | 'private';
  bytes: Uint8Array;
}

export interface AnchorTargetSpec {
  id: string;
  citekey: string;
  quote: string;
}

export const ANCHOR_SPECS: AnchorTargetSpec[] = [
  {
    id: 'k3m9p2',
    citekey: 'vance-archive',
    quote: 'A personal archive succeeds only when every note preserves the path back to its primary source.',
  },
  {
    id: 'm7q4x9',
    citekey: 'vance-archive',
    quote: "Marginalia are not mere decoration; they are the scaffolding of a reader's second memory.",
  },
  {
    id: 'r2v8n5',
    citekey: 'pendelton-letters',
    quote: 'Silence in the study allows old letters to speak without the clamour of passing fashion.',
  },
];

const FIXED_DATE = new Date('2025-01-01T00:00:00.000Z');
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 72;
const MAX_LINE_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BODY_SIZE = 11;
const LINE_STEP = 15; // <= 1.5 * 11 so joinTextItems keeps single '\n'
const PARA_EXTRA_GAP = 14; // 15 + 14 = 29 > 1.5 * 11 so joinTextItems inserts '\n\n'

function wrapParagraph(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface PageContent {
  heading?: string;
  paragraphs: string[];
  footerLabel: string;
}

async function buildBookPdf(pages: PageContent[], hasRomanFrontMatter: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);

  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);

  for (const spec of pages) {
    const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - 76;

    if (spec.heading) {
      page.drawText(spec.heading, { x: MARGIN_X, y, size: 15, font: bold });
      y -= 28;
    }

    for (const para of spec.paragraphs) {
      const lines = wrapParagraph(para, regular, BODY_SIZE, MAX_LINE_WIDTH);
      for (const line of lines) {
        page.drawText(line, { x: MARGIN_X, y, size: BODY_SIZE, font: regular });
        y -= LINE_STEP;
      }
      y -= PARA_EXTRA_GAP;
    }

    page.drawText(spec.footerLabel, {
      x: PAGE_WIDTH / 2 - regular.widthOfTextAtSize(spec.footerLabel, 10) / 2,
      y: 44,
      size: 10,
      font: regular,
    });
  }

  if (hasRomanFrontMatter) {
    doc.catalog.set(
      PDFName.of('PageLabels'),
      doc.context.obj({
        Nums: [0, { S: PDFName.of('r') }, 4, { S: PDFName.of('D') }],
      }),
    );
  }

  return new Uint8Array(await doc.save());
}

const ARCHIVE_THEMES = [
  'classification and provenance',
  'commonplace notebooks and indexing',
  'patient reading across decades',
  'marginal annotation and cross-references',
  'custody of family letters and drafts',
  'bibliographic continuity in small libraries',
];

function makeArchiveBodyPage(bodyPageNum: number): PageContent {
  const theme = ARCHIVE_THEMES[(bodyPageNum - 1) % ARCHIVE_THEMES.length]!;
  const chapterNum = Math.ceil(bodyPageNum / 5);
  const heading =
    bodyPageNum % 5 === 1 ? `Chapter ${chapterNum}: On ${theme}` : undefined;

  const p1 =
    `Section ${bodyPageNum} considers ${theme} in the daily craft of keeping a personal archive. ` +
    `Readers who accumulate books over many years soon discover that memory alone cannot hold every argument, ` +
    `date, and cross-reference in order without an external ledger.`;

  let p2 =
    `When a passage is transcribed into a notebook without page numbers or edition details, its force weakens ` +
    `as soon as the context around it fades. Careful citation turns isolated fragments back into durable evidence ` +
    `for later study and reflection.`;

  if (bodyPageNum === 12) {
    p2 =
      `Many collections fail not from lack of material, but from severed provenance between excerpt and book. ` +
      `A personal archive succeeds only when every note preserves the path back to its primary source. ` +
      `With that link intact, a reader can verify any claim in seconds rather than hunting through shelves.`;
  } else if (bodyPageNum === 21) {
    p2 =
      `Scholars of Renaissance notebooks often remarked on how brief pencil marks transformed a static volume ` +
      `into an active dialogue. Marginalia are not mere decoration; they are the scaffolding of a reader's second memory. ` +
      `Over time, those anchored notes reveal how one's questions matured across seasons.`;
  }

  const p3 =
    `Even a modest desk shelf benefits from consistent habits: record the edition, note the paragraph, ` +
    `and revisit older entries before adding new commentary. Page ${bodyPageNum} closes this meditation on ${theme}.`;

  return {
    heading,
    paragraphs: [p1, p2, p3],
    footerLabel: String(bodyPageNum),
  };
}

export async function generateSeedBooks(): Promise<SeedBookSpec[]> {
  // Book 1: 4 pages of roman-numeral front matter (i-iv) + 30 body pages (1-30) = 34 pages total.
  const book1Pages: PageContent[] = [
    {
      heading: 'THE ART OF THE PERSONAL ARCHIVE',
      paragraphs: [
        'By Clara Vance. First Study Press Edition.',
        'A practical and philosophical treatise on commonplace books, verifiable citations, and long-lived private libraries.',
      ],
      footerLabel: 'i',
    },
    {
      heading: 'Preface',
      paragraphs: [
        'Every private library begins modestly: a handful of annotated volumes, a box of correspondence, and a notebook kept beside the lamp.',
        'This volume gathers thirty short studies written for readers who wish their notes to outlast changing software and passing habits.',
      ],
      footerLabel: 'ii',
    },
    {
      heading: 'Note on Method',
      paragraphs: [
        'Throughout this treatise, references distinguish between the physical page printed at the foot of the leaf and the sequence of leaves in the binding.',
        'Front matter uses lowercase Roman numerals so that chapter one opens cleanly on page one.',
      ],
      footerLabel: 'iii',
    },
    {
      heading: 'Contents',
      paragraphs: [
        'Chapters I-II: Classification, Provenance, and Commonplace Notebooks (pp. 1-10).',
        'Chapters III-IV: Patient Reading and Marginal Annotation (pp. 11-20).',
        'Chapters V-VI: Family Letters and Bibliographic Continuity (pp. 21-30).',
      ],
      footerLabel: 'iv',
    },
  ];
  for (let p = 1; p <= 30; p++) {
    book1Pages.push(makeArchiveBodyPage(p));
  }

  const book1Bytes = await buildBookPdf(book1Pages, true);

  // Book 2: Shorter second book by a different author (8 pages, private visibility).
  const book2Pages: PageContent[] = [];
  for (let p = 1; p <= 8; p++) {
    const p1 =
      `Letter ${p} from the winter study. Outside the window the cedar branches hold the morning frost, ` +
      `while the desk lamp warms the bindings along the lower shelf.`;
    const p2 =
      p === 3
        ? `Do not hurry to publish every private reflection to the wider world. Silence in the study allows old letters to speak without the clamour of passing fashion. Those pages kept for oneself often carry the truest record.`
        : `Correspondence preserved across years teaches patience. What felt urgent in autumn reads differently when winter settles over the garden.`;
    book2Pages.push({
      heading: p === 1 ? 'LETTERS FROM A QUIET STUDY' : `Letter ${p}`,
      paragraphs: [p1, p2],
      footerLabel: String(p),
    });
  }
  const book2Bytes = await buildBookPdf(book2Pages, false);

  return [
    {
      filename: 'the-art-of-the-personal-archive.pdf',
      citekey: 'vance-archive',
      title: 'The Art of the Personal Archive',
      author: 'Clara Vance',
      year: 2021,
      editionLabel: '2021 Study Press',
      visibility: 'family',
      bytes: book1Bytes,
    },
    {
      filename: 'letters-from-a-quiet-study.pdf',
      citekey: 'pendelton-letters',
      title: 'Letters from a Quiet Study',
      author: 'Arthur Pendelton',
      year: 1924,
      editionLabel: '1924 Private Print',
      visibility: 'private',
      bytes: book2Bytes,
    },
  ];
}
