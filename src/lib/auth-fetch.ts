import { auth } from '@/lib/firebase';

/**
 * Wrapper around `fetch` that attaches the current Firebase user's ID token
 * as a Bearer token in the `Authorization` header when signed in.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
    await (auth as unknown as { authStateReady: () => Promise<void> }).authStateReady().catch(() => {});
  }
  const currentUser = auth.currentUser;
  if (currentUser && !headers.has('Authorization')) {
    try {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch (err) {
      console.warn('[authFetch] Failed to obtain Firebase ID token:', err);
    }
  }
  return fetch(input, { ...init, headers });
}
