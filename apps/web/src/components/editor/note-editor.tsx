import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { EyeIcon, Loader2Icon, SaveIcon } from 'lucide-react';
import { toast } from 'sonner';
import { NoteArticle } from '~/components/notes/note-article';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { Textarea } from '~/components/ui/textarea';
import { previewNote, saveNote, type DiffLine, type SaveNoteResult } from '~/server/notes';
import { ConflictDialog } from './conflict-dialog';

const LazyCodeMirrorPane = lazy(() => import('./codemirror-pane'));

export interface NoteEditorProps {
  mode: 'edit' | 'new';
  initialPath: string;
  initialContent: string;
  initialHash: string | null;
  slug?: string;
  canChangePath?: boolean;
  onSaved?: (result: Extract<SaveNoteResult, { conflict: false }>) => void;
  onReloadFromDisk?: () => Promise<{ content: string; hash: string } | null>;
}

export function NoteEditor({
  mode,
  initialPath,
  initialContent,
  initialHash,
  slug,
  canChangePath = mode === 'new',
  onSaved,
  onReloadFromDisk,
}: NoteEditorProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [path, setPath] = useState(initialPath);
  const [content, setContent] = useState(initialContent);
  const [savedContent, setSavedContent] = useState(initialContent);
  const [baseHash, setBaseHash] = useState<string | null>(initialHash);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const [previewPending, setPreviewPending] = useState(false);
  const [frontmatterError, setFrontmatterError] = useState<string | null>(null);

  const [conflict, setConflict] = useState<{ conflictPath: string; diff: DiffLine[] } | null>(null);
  const [mounted, setMounted] = useState(false);

  const isDirty = content !== savedContent || (mode === 'edit' && path !== initialPath);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Reset when loader data changes (e.g. navigating between notes).
  useEffect(() => {
    setPath(initialPath);
    setContent(initialContent);
    setSavedContent(initialContent);
    setBaseHash(initialHash);
    setError(null);
    setConflict(null);
  }, [initialPath, initialContent, initialHash]);

  // Warn before closing tab with unsaved edits.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Debounced live preview via server function.
  const previewSeq = useRef(0);
  useEffect(() => {
    const seq = ++previewSeq.current;
    setPreviewPending(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await previewNote({ data: { content, path } });
        if (previewSeq.current !== seq) return;
        setPreviewHtml(res.html);
        setPreviewTitle(res.title);
        setFrontmatterError(res.frontmatterError);
      } catch {
        // Keep previous preview on transient error.
      } finally {
        if (previewSeq.current === seq) setPreviewPending(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [content, path]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await saveNote({ data: { path, content, baseHash } });
      if (res.conflict) {
        setConflict({ conflictPath: res.conflictPath, diff: res.diff });
        toast.warning('Save conflict: wrote a separate conflict copy.');
        return;
      }
      setSavedContent(content);
      setBaseHash(res.hash);
      setPath(res.path);
      toast.success('Saved');
      onSaved?.(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save note.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }, [saving, path, content, baseHash, onSaved]);

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  // Global Ctrl/Cmd+S shortcut.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void handleSave();
  }

  async function handleReload() {
    if (!onReloadFromDisk) return;
    const fresh = await onReloadFromDisk();
    if (!fresh) return;
    setContent(fresh.content);
    setSavedContent(fresh.content);
    setBaseHash(fresh.hash);
    toast.info('Reloaded disk version');
  }

  const editorFallback = (
    <Textarea
      id="note-body-fallback"
      aria-label="Note markdown editor"
      value={content}
      onChange={(e) => setContent(e.target.value)}
      className="min-h-[55dvh] font-mono text-sm"
    />
  );

  const editorNode = mounted ? (
    <Suspense fallback={editorFallback}>
      <LazyCodeMirrorPane value={content} onChange={setContent} onSave={handleSave} />
    </Suspense>
  ) : (
    editorFallback
  );

  const previewNode = (
    <div className="min-h-[55dvh] rounded-lg border bg-card p-4 sm:p-5" aria-label="Live preview">
      <div className="mb-3 flex items-center justify-between gap-2 border-b pb-2 text-xs text-muted-foreground">
        <span className="truncate font-serif text-sm font-medium text-foreground">
          {previewTitle || 'Preview'}
        </span>
        {previewPending ? <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" /> : null}
      </div>
      {frontmatterError ? (
        <p role="alert" className="mb-3 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          Frontmatter warning: {frontmatterError}
        </p>
      ) : null}
      {previewHtml ? (
        <NoteArticle html={previewHtml} interactive={false} />
      ) : (
        <p className="font-serif text-sm text-muted-foreground">Start writing to see the rendered preview.</p>
      )}
    </div>
  );

  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid w-full gap-1.5 sm:max-w-md">
          <Label htmlFor="note-path">Vault path</Label>
          <Input
            id="note-path"
            name="path"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            readOnly={!canChangePath}
            placeholder="notes/my-note.md"
            className="font-mono text-xs"
            aria-describedby="note-path-help"
          />
          <p id="note-path-help" className="text-xs text-muted-foreground">
            {canChangePath
              ? 'Use notes/, journal/, or posts/ and end with .md.'
              : 'Type [[ for note links and [@ for citations.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty ? (
            <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">
              Unsaved changes
            </Badge>
          ) : (
            <Badge variant="secondary">Saved</Badge>
          )}
          {slug ? (
            <Button variant="outline" size="sm" render={<Link to="/n/$" params={{ _splat: slug }} />}>
              <EyeIcon aria-hidden="true" />
              View note
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {/* Mobile: tabs. Desktop: side by side. Only one layout is mounted, so there is one CodeMirror instance. */}
      {isDesktop ? (
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0">{editorNode}</div>
          <div className="min-w-0">{previewNode}</div>
        </div>
      ) : (
        <Tabs defaultValue="write">
          <TabsList>
            <TabsTrigger value="write">Write</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>
          <TabsContent value="write">{editorNode}</TabsContent>
          <TabsContent value="preview">{previewNode}</TabsContent>
        </Tabs>
      )}

      <p className="text-xs text-muted-foreground">
        Press <kbd className="rounded border bg-muted px-1 py-0.5 font-mono text-[11px]">Ctrl/Cmd+S</kbd> to save.
        Changed files on disk are never overwritten; conflicts are saved to a separate copy.
      </p>

      {conflict ? (
        <ConflictDialog
          open={Boolean(conflict)}
          onOpenChange={(open) => {
            if (!open) setConflict(null);
          }}
          conflictPath={conflict.conflictPath}
          diff={conflict.diff}
          onReload={onReloadFromDisk ? handleReload : undefined}
        />
      ) : null}
    </form>
  );
}

/** True while the media query matches. False during SSR and the first client render. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, [query]);
  return matches;
}
