export type LogoutResult =
  | { kind: 'ok' } // 204: the session is ended on the server
  | { kind: 'unauthenticated' } // 401: there was no session any more, which is where sign out was heading
  | { kind: 'forbidden' } // 403: the CSRF token was not accepted, so the person is still signed in
  | { kind: 'failed' } // anything else, including a network error

// POST /api/logout (UC2, S5). The token is the csrfToken GET /api/me returned. The server ends
// the session and asks the browser to drop the cookie; 204 has no body to check.
export async function logout(csrfToken: string, signal?: AbortSignal): Promise<LogoutResult> {
  try {
    const res = await fetch('/api/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      signal,
    })
    if (res.status === 204) return { kind: 'ok' }
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    return { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
