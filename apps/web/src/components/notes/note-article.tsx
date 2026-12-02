import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { useRouter } from '@tanstack/react-router';
import { BookOpenIcon, ExternalLinkIcon } from 'lucide-react';

interface ActiveCiteCard {
  el: HTMLAnchorElement;
  label: string;
  quote: string | null;
  title: string | null;
  citekey: string | null;
  href: string;
  missing: boolean;
  top: number;
  left: number;
  placement: 'above' | 'below';
}

function extractMissingTitle(anchor: HTMLAnchorElement): string {
  const cached = anchor.dataset.missingTitle;
  if (cached) return cached;
  const href = anchor.getAttribute('href') ?? '';
  if (href.startsWith('/n/')) {
    const raw = href.slice(3).split('#')[0]?.split('?')[0] ?? '';
    try {
      const decoded = decodeURIComponent(raw).trim();
      const base = decoded.includes('/') ? decoded.split('/').pop() ?? decoded : decoded;
      if (base) return base;
    } catch {
      // fall back to textContent below
    }
  }
  return anchor.textContent?.trim() || 'Untitled';
}

function computePopoverCoords(el: HTMLElement): { top: number; left: number; placement: 'above' | 'below' } {
  const rect = el.getBoundingClientRect();
  const cardWidth = Math.min(340, window.innerWidth - 24);
  const half = cardWidth / 2;
  const center = rect.left + rect.width / 2;
  const left = Math.max(12, Math.min(window.innerWidth - cardWidth - 12, center - half));
  const spaceBelow = window.innerHeight - rect.bottom;
  const placement: 'above' | 'below' = spaceBelow < 180 && rect.top > 180 ? 'above' : 'below';
  const top = placement === 'below' ? rect.bottom + 8 : rect.top - 8;
  return { top, left, placement };
}

/**
 * Renders sanitized note HTML (from `@hoard/markdown` via DB or `previewNote`),
 * intercepts internal links for client-side navigation, rewrites missing wikilinks to `/new?title=…`,
 * and shows an accessible hover/focus popover on `a.cite` elements via event delegation.
 */
export function NoteArticle({ html, interactive = true }: { html: string; interactive?: boolean }) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [activeCite, setActiveCite] = useState<ActiveCiteCard | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setActiveCite(null);
    }, 150);
  }, [cancelClose]);

  useEffect(() => {
    return () => cancelClose();
  }, [cancelClose]);

  // Update missing wikilink hrefs to /new?title=... so right-click / status previews match client navigation.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setActiveCite(null);
    const missingLinks = el.querySelectorAll<HTMLAnchorElement>('a.wikilink[data-exists="false"]');
    for (const anchor of missingLinks) {
      const title = extractMissingTitle(anchor);
      anchor.dataset.missingTitle = title;
      anchor.setAttribute('href', `/new?title=${encodeURIComponent(title)}`);
    }
  }, [html]);

  const showCardFor = useCallback(
    (anchor: HTMLAnchorElement) => {
      cancelClose();
      const quote = anchor.getAttribute('data-quote');
      const rawTitle = anchor.getAttribute('title');
      const label = anchor.textContent?.trim() || anchor.getAttribute('data-citekey') || 'Citation';
      const coords = computePopoverCoords(anchor);
      setActiveCite({
        el: anchor,
        label,
        quote,
        title: rawTitle && rawTitle !== quote ? rawTitle : null,
        citekey: anchor.getAttribute('data-citekey'),
        href: anchor.getAttribute('href') ?? '',
        missing: anchor.classList.contains('cite-missing'),
        ...coords,
      });
    },
    [cancelClose],
  );

  function handleMouseOver(e: MouseEvent<HTMLDivElement>) {
    const citeEl = (e.target as HTMLElement | null)?.closest('a.cite') as HTMLAnchorElement | null;
    if (!citeEl || !containerRef.current?.contains(citeEl)) return;
    showCardFor(citeEl);
  }

  function handleMouseOut(e: MouseEvent<HTMLDivElement>) {
    const citeEl = (e.target as HTMLElement | null)?.closest('a.cite') as HTMLAnchorElement | null;
    if (!citeEl) return;
    const related = e.relatedTarget as Node | null;
    if (related && (citeEl.contains(related) || popoverRef.current?.contains(related))) return;
    scheduleClose();
  }

  function handleFocusIn(e: FocusEvent<HTMLDivElement>) {
    const citeEl = (e.target as HTMLElement | null)?.closest('a.cite') as HTMLAnchorElement | null;
    if (!citeEl || !containerRef.current?.contains(citeEl)) return;
    showCardFor(citeEl);
  }

  function handleFocusOut(e: FocusEvent<HTMLDivElement>) {
    const related = e.relatedTarget as Node | null;
    if (related && (containerRef.current?.contains(related) || popoverRef.current?.contains(related))) {
      return;
    }
    scheduleClose();
  }

  function handleClick(e: MouseEvent<HTMLDivElement>) {
    if (!interactive) return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const anchor = (e.target as HTMLElement | null)?.closest('a') as HTMLAnchorElement | null;
    if (!anchor || !containerRef.current?.contains(anchor)) return;
    if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;

    const href = anchor.getAttribute('href');
    if (!href || href.startsWith('#')) return;

    if (anchor.matches('a.wikilink[data-exists="false"]')) {
      e.preventDefault();
      setActiveCite(null);
      const title = extractMissingTitle(anchor);
      void router.navigate({ to: '/new', search: { title } });
      return;
    }

    if (href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/f/') && !href.startsWith('/api/')) {
      e.preventDefault();
      setActiveCite(null);
      void router.navigate({ href });
    }
  }

  useEffect(() => {
    if (!activeCite) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setActiveCite(null);
        activeCite.el.focus();
      }
    };
    const onScrollOrResize = () => setActiveCite(null);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [activeCite]);

  return (
    <>
      <div
        ref={containerRef}
        className="prose-note"
        onMouseOver={handleMouseOver}
        onMouseOut={handleMouseOut}
        onFocus={handleFocusIn}
        onBlur={handleFocusOut}
        onClick={handleClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />

      {activeCite ? (
        <div
          ref={popoverRef}
          role="region"
          aria-label={`Citation details for ${activeCite.label}`}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          onFocusCapture={cancelClose}
          onBlurCapture={(e) => {
            const related = e.relatedTarget as Node | null;
            if (related && (popoverRef.current?.contains(related) || activeCite.el.contains(related))) return;
            scheduleClose();
          }}
          style={{
            position: 'fixed',
            top: activeCite.top,
            left: activeCite.left,
            transform: activeCite.placement === 'above' ? 'translateY(-100%)' : undefined,
            width: 'min(21.25rem, calc(100vw - 1.5rem))',
          }}
          className="z-50 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-sans text-xs font-semibold text-primary">{activeCite.label}</p>
              {activeCite.title ? (
                <p className="mt-0.5 truncate font-serif text-xs text-muted-foreground">{activeCite.title}</p>
              ) : null}
            </div>
          </div>

          {activeCite.quote ? (
            <blockquote className="mt-2 border-l-2 border-primary/40 pl-2.5 font-serif text-xs leading-relaxed text-foreground">
              {activeCite.quote}
            </blockquote>
          ) : activeCite.missing ? (
            <p className="mt-2 text-xs text-muted-foreground">
              This citekey is not in the library yet.
            </p>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              Reference to @{activeCite.citekey ?? 'work'}.
            </p>
          )}

          {!activeCite.missing && activeCite.href && activeCite.href !== '#' ? (
            <div className="mt-2.5 flex items-center justify-end border-t pt-2">
              <a
                href={activeCite.href}
                onClick={(e) => {
                  if (!interactive) {
                    e.preventDefault();
                    return;
                  }
                  if (activeCite.href.startsWith('/')) {
                    e.preventDefault();
                    const href = activeCite.href;
                    setActiveCite(null);
                    void router.navigate({ href });
                  }
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                {activeCite.href.startsWith('/read/') ? (
                  <>
                    <BookOpenIcon className="size-3.5" aria-hidden="true" />
                    Open in reader
                  </>
                ) : (
                  <>
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                    View work
                  </>
                )}
              </a>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
