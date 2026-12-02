import { AlertTriangleIcon, RefreshCwIcon } from 'lucide-react';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { cn } from '~/lib/utils';
import type { DiffLine } from '~/server/notes';

export function ConflictDialog({
  open,
  onOpenChange,
  conflictPath,
  diff,
  onReload,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflictPath: string;
  diff: DiffLine[];
  onReload?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-serif text-lg">
            <AlertTriangleIcon className="size-5 text-destructive" aria-hidden="true" />
            Save conflict detected
          </DialogTitle>
          <DialogDescription>
            The file changed on disk after you loaded it. To avoid overwriting those changes, your edits were written
            to a separate conflict copy:
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-muted/60 px-3 py-2 font-mono text-xs break-all">
          {conflictPath}
        </div>

        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            Diff (disk <span className="text-destructive">−</span> vs your edits{' '}
            <span className="text-emerald-700 dark:text-emerald-400">+</span>)
          </span>
          <div
            role="region"
            aria-label="Line diff between disk version and your edits"
            className="max-h-72 overflow-auto rounded-md border bg-card font-mono text-xs leading-relaxed"
          >
            {diff.length === 0 ? (
              <p className="p-3 text-muted-foreground">No line differences.</p>
            ) : (
              <pre className="m-0 p-2">
                {diff.map((d, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'px-2 whitespace-pre-wrap break-words',
                      d.type === 'remove' && 'bg-destructive/10 text-destructive',
                      d.type === 'add' && 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
                      d.type === 'same' && 'text-muted-foreground',
                    )}
                  >
                    <span className="mr-2 inline-block w-3 select-none opacity-70">
                      {d.type === 'remove' ? '-' : d.type === 'add' ? '+' : ' '}
                    </span>
                    {d.line || ' '}
                  </div>
                ))}
              </pre>
            )}
          </div>
        </div>

        <DialogFooter>
          {onReload ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onReload();
                onOpenChange(false);
              }}
            >
              <RefreshCwIcon aria-hidden="true" />
              Reload disk version
            </Button>
          ) : null}
          <Button type="button" onClick={() => onOpenChange(false)}>
            Keep editing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
