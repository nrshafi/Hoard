import { createFileRoute } from '@tanstack/react-router';
import { handleVaultFile } from '~/server/files';

/** Vault attachments (images etc.): owner, or embedded by a note the viewer can see. See src/server/files.ts. */
export const Route = createFileRoute('/f/vault/$')({
  server: {
    handlers: {
      GET: ({ request, params }) => handleVaultFile(request, params._splat ?? ''),
      HEAD: ({ request, params }) => handleVaultFile(request, params._splat ?? ''),
    },
  },
});
