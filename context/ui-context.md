# UI Context

## Theme

Calm, bookish and reading-first. Warm paper-like neutrals, one muted blue accent, serif type for content, sans
for UI chrome. Light and dark mode (class strategy, `.dark` on `<html>`), chosen by a light/dark/system toggle and
persisted in `localStorage`; an inline script sets the class before first paint. No marketing-style hero sections.
Bangla text must render well everywhere.

## Colors

Tokens live in `apps/web/src/styles/app.css` as CSS variables (shadcn naming) and are exposed to Tailwind through
`@theme inline` (`bg-background`, `text-muted-foreground`, …). Components use these tokens only.

| Role | CSS variable | Light | Dark |
| --- | --- | --- | --- |
| Page background | `--background` | `oklch(0.98 0.008 85)` | `oklch(0.18 0.008 70)` |
| Text | `--foreground` | `oklch(0.21 0.012 70)` | `oklch(0.92 0.012 82)` |
| Surface (cards, popovers) | `--card`, `--popover` | `oklch(0.995 0.004 85)` | `oklch(0.215 0.009 70)` |
| Muted surface | `--muted` | `oklch(0.948 0.011 82)` | `oklch(0.26 0.01 70)` |
| Muted text | `--muted-foreground` | `oklch(0.47 0.014 70)` | `oklch(0.69 0.014 78)` |
| Primary accent | `--primary` | `oklch(0.39 0.085 245)` | `oklch(0.72 0.095 240)` |
| Border, input | `--border`, `--input` | `oklch(0.885 0.013 80)` | `oklch(0.31 0.01 70)` |
| Focus ring | `--ring` | `oklch(0.45 0.085 245)` | `oklch(0.72 0.095 240)` |
| Error | `--destructive` | `oklch(0.52 0.165 22)` | `oklch(0.66 0.16 22)` |

The PDF reader has its own variables in `packages/reader/src/reader.css` (`--reader-bg`, `--reader-fg`,
`--reader-accent`, `--reader-highlight`, …); the web app maps its tokens onto them.

## Typography

All fonts are self-hosted through `@fontsource` packages (the CSP blocks font CDNs).

| Role | Font | Variable |
| --- | --- | --- |
| UI text | Inter, then Noto Sans Bengali | `--font-sans` |
| Note bodies, content headings | Literata, then Noto Serif Bengali | `--font-serif` |
| Code, paths | JetBrains Mono | `--font-mono` |

## Border Radius

Base `--radius: 0.5rem`; Tailwind steps are derived from it (`--radius-sm` 0.6×, `--radius-md` 0.8×,
`--radius-lg` 1×, `--radius-xl` 1.4×).

| Context | Class |
| --- | --- |
| Buttons, inputs | `rounded-lg` (small buttons cap at `--radius-md`) |
| Badges, citation pills (`a.cite`) | fully rounded (`rounded-4xl` / `border-radius: 9999px`) |
| Cards, dialogs | `rounded-xl` |
| Popovers, list items, small panels | `rounded-lg` |

## Component Library

shadcn/ui with the `base-nova` style (Base UI primitives) on Tailwind 4. Generated components live in
`apps/web/src/components/ui/`; add new ones with the shadcn CLI rather than writing them by hand (`shadcn` skill).
A `Button` with a `render` prop (for example `render={<Link />}`) renders a link and sets `nativeButton={false}`
automatically. Toasts use sonner.

Rendered note HTML uses these classes (styled under `.prose-note`): `a.wikilink`, `a.wikilink[data-exists="false"]`
(dashed, red: missing target), `span.cite-group`, `a.cite` (small pill), `a.cite-missing`, `img.embed`.

## Layout Patterns

- App shell: sticky top bar (`h-14`, bottom border) with logo, nav (Notes, Blog, Library, Admin for owners),
  search box, theme toggle and user menu. Below `md` the nav moves into a left Sheet.
- Content: centred `max-w-7xl` container with `px-4 py-6`; reading pages use narrower `max-w-3xl`/`max-w-5xl`
  columns via `PageContainer`.
- Note page: article plus a right sidebar (contents, backlinks, cited works) that stacks below the article on
  small screens.
- Editor: CodeMirror and live preview side by side from 1024 px, tabs (Write / Preview) below. Only one layout is
  mounted at a time.
- Reader (`/read/*`): full-bleed, full-height below the top bar, with its own toolbar (outline, page/label input,
  zoom, find, dark mode).
- Sign-in and invite pages render without the app shell, as a centred card.

## Icons

lucide-react, stroke icons. `size-4` inline and in buttons, `size-3.5` in small buttons and badges. Decorative
icons get `aria-hidden="true"`; icon-only buttons get an `aria-label`.
