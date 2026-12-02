import { lazy, Suspense } from 'react';
import { ClientOnly } from '@tanstack/react-router';
import type { ReaderData } from '~/server/reader';

// Lazy + ClientOnly: the server never imports pdf.js (it needs DOM APIs).
const ReaderView = lazy(() => import('./reader-view'));

function ReaderSkeleton() {
  return (
    <div className="grid flex-1 place-items-center text-sm text-muted-foreground" role="status">
      Loading reader…
    </div>
  );
}

export function ReaderMount({ data, initialPage }: { data: ReaderData; initialPage: number }) {
  return (
    <ClientOnly fallback={<ReaderSkeleton />}>
      <Suspense fallback={<ReaderSkeleton />}>
        <ReaderView data={data} initialPage={initialPage} />
      </Suspense>
    </ClientOnly>
  );
}
