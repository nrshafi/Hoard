import { createFileRoute } from '@tanstack/react-router';
import { handleEditionFile } from '~/server/files';

/** Book files: canView(edition) or 404. See src/server/files.ts for the rules. */
export const Route = createFileRoute('/f/edition/$id')({
  server: {
    handlers: {
      GET: ({ request, params }) => handleEditionFile(request, params.id),
      HEAD: ({ request, params }) => handleEditionFile(request, params.id),
    },
  },
});
