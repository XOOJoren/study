export type CheckInResult =
  | { kind: 'ok'; checkInAt: string } // 201: the row is saved; this is the time the database recorded
  | { kind: 'unauthenticated' } // 401: not signed in, or the session expired
  | { kind: 'forbidden' } // 403: the CSRF token was not accepted
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

// POST /api/attendance/check-in. No body: who is checking in comes from the session cookie, and
// the token is the csrfToken GET /api/me returned. Never throws, so the page only handles a result.
export async function checkIn(csrfToken: string, signal?: AbortSignal): Promise<CheckInResult> {
  try {
    const res = await fetch('/api/attendance/check-in', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      signal,
    })

    // Not signed in, or the token was rejected.
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status !== 201) return { kind: 'failed' }

    // Read the reply and look for the check-in time.
    const body: unknown = await res.json()
    const at = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).checkInAt : undefined
    return typeof at === 'string' ? { kind: 'ok', checkInAt: at } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}