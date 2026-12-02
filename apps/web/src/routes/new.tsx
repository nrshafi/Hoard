import { useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { slugify, type NoteType, type Visibility } from '@hoard/core';
import { NoteEditor } from '~/components/editor/note-editor';
import { PageHeader } from '~/components/page';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { requireUser } from '~/lib/guards';

interface NewSearch {
  title?: string;
}

type FolderChoice = 'notes' | 'journal' | 'posts';

function buildInitialTemplate(title: string, type: NoteType, visibility: Visibility): string {
  const cleanTitle = title.trim() || 'Untitled';
  const lines = [
    '---',
    `title: ${JSON.stringify(cleanTitle)}`,
    `type: ${type}`,
    `visibility: ${visibility}`,
  ];
  if (type === 'post' || type === 'journal') {
    lines.push(`date: ${JSON.stringify(new Date().toISOString().slice(0, 10))}`);
  }
  lines.push('---', '', `# ${cleanTitle}`, '', '');
  return lines.join('\n');
}

function buildInitialPath(folder: FolderChoice, title: string): string {
  const base = slugify(title.trim()) || 'untitled';
  return `${folder}/${base}.md`;
}

export const Route = createFileRoute('/new')({
  beforeLoad: requireUser,
  validateSearch: (search: Record<string, unknown>): NewSearch => {
    const title = typeof search.title === 'string' ? search.title.trim().slice(0, 200) : undefined;
    return title ? { title } : {};
  },
  head: () => ({ meta: [{ title: 'New note · Hoard' }] }),
  component: NewPage,
});

function NewPage() {
  const { title: searchTitle } = Route.useSearch();
  const navigate = useNavigate();

  const initialTitle = searchTitle ?? '';
  const [folder, setFolder] = useState<FolderChoice>('notes');
  const [noteType, setNoteType] = useState<NoteType>('note');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [title, setTitle] = useState(initialTitle);
  const [templateVersion, setTemplateVersion] = useState(0);

  const initialPath = buildInitialPath(folder, title);
  const initialContent = buildInitialTemplate(title, noteType, visibility);

  function applyMetaChange(next: { folder?: FolderChoice; type?: NoteType; visibility?: Visibility; title?: string }) {
    if (next.folder !== undefined) {
      setFolder(next.folder);
      if (next.type === undefined) {
        setNoteType(next.folder === 'posts' ? 'post' : next.folder === 'journal' ? 'journal' : 'note');
      }
    }
    if (next.type !== undefined) setNoteType(next.type);
    if (next.visibility !== undefined) setVisibility(next.visibility);
    if (next.title !== undefined) setTitle(next.title);
    setTemplateVersion((v) => v + 1);
  }

  return (
    <>
      <PageHeader
        title="New note"
        description="Draft in Markdown with [[wikilinks]] and [@citations]."
      />

      <div className="mb-4 grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-4">
        <div className="grid gap-1 sm:col-span-2">
          <Label htmlFor="new-title">Title</Label>
          <Input
            id="new-title"
            value={title}
            onChange={(e) => applyMetaChange({ title: e.target.value })}
            placeholder="Untitled note"
          />
        </div>

        <div className="grid gap-1">
          <Label htmlFor="new-folder">Folder</Label>
          <select
            id="new-folder"
            value={folder}
            onChange={(e) => applyMetaChange({ folder: e.target.value as FolderChoice })}
            className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="notes">notes/</option>
            <option value="journal">journal/</option>
            <option value="posts">posts/</option>
          </select>
        </div>

        <div className="grid gap-1">
          <Label htmlFor="new-visibility">Visibility</Label>
          <select
            id="new-visibility"
            value={visibility}
            onChange={(e) => applyMetaChange({ visibility: e.target.value as Visibility })}
            className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="private">Private</option>
            <option value="family">Family</option>
            <option value="friends">Friends</option>
            <option value="users">All users</option>
          </select>
        </div>
      </div>

      <NoteEditor
        key={`${searchTitle ?? ''}-${templateVersion}`}
        mode="new"
        initialPath={initialPath}
        initialContent={initialContent}
        initialHash={null}
        canChangePath={true}
        onSaved={(res) => {
          void navigate({ to: '/edit/$', params: { _splat: res.slug }, replace: true });
        }}
      />
    </>
  );
}
