import { Link } from '@tanstack/react-router';
import type { NoteRef } from '~/server/library';

/** Compact list of notes (already filtered by canView on the server). `href` is /n/<slug>. */
export function NoteList({ notes, empty }: { notes: NoteRef[]; empty: string }) {
  if (notes.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid gap-1 text-sm">
      {notes.map((n) => (
        <li key={n.id}>
          <Link to="/n/$" params={{ _splat: n.slug }} className="underline-offset-4 hover:underline">
            {n.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A sanitised, pre-rendered note body (notes.html comes from @hoard/markdown's sanitising pipeline). */
export function RenderedNote({ html }: { html: string }) {
  return <div className="prose-note" dangerouslySetInnerHTML={{ __html: html }} />;
}
