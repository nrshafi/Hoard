import { GlobeIcon, HomeIcon, LockIcon, UsersIcon } from 'lucide-react';
import type { Visibility } from '@hoard/core';
import { Badge } from '~/components/ui/badge';
import { cn } from '~/lib/utils';

const VISIBILITY_META: Record<
  Visibility,
  { label: string; icon: typeof LockIcon; description: string }
> = {
  private: { label: 'Private', icon: LockIcon, description: 'Visible only to you and the owner' },
  family: { label: 'Family', icon: HomeIcon, description: 'Visible to family members' },
  friends: { label: 'Friends', icon: UsersIcon, description: 'Visible to friends' },
  users: { label: 'All users', icon: GlobeIcon, description: 'Visible to all signed-in users' },
};

export function VisibilityBadge({
  visibility,
  compact = false,
  className,
}: {
  visibility: Visibility;
  compact?: boolean;
  className?: string;
}) {
  const meta = VISIBILITY_META[visibility] ?? VISIBILITY_META.private;
  const Icon = meta.icon;
  if (compact) {
    return (
      <span
        className={cn('inline-flex items-center gap-1 text-xs text-muted-foreground', className)}
        title={meta.description}
        aria-label={`Visibility: ${meta.label}`}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only">{meta.label}</span>
      </span>
    );
  }
  return (
    <Badge variant="outline" className={cn('gap-1 font-normal text-muted-foreground', className)} title={meta.description}>
      <Icon className="size-3" aria-hidden="true" />
      <span>{meta.label}</span>
    </Badge>
  );
}

const TYPE_LABELS: Record<string, string> = {
  note: 'Note',
  post: 'Post',
  journal: 'Journal',
};

export function NoteTypeBadge({ type, className }: { type: string; className?: string }) {
  const label = TYPE_LABELS[type] ?? type;
  return (
    <Badge variant="secondary" className={cn('font-normal capitalize', className)}>
      {label}
    </Badge>
  );
}

export function formatUtcDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatIsoDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
