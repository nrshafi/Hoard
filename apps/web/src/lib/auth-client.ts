import { createAuthClient } from 'better-auth/react';

/** Browser-side Better Auth client; talks to the `/api/auth/*` server route on the same origin. */
export const authClient = createAuthClient();
