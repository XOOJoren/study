import type { LoginRequest } from './types.ts'

// What the login page needs to know about an attempt, and nothing more. The API
// answers 401 for a wrong password and for an unknown email alike (memo UC1), so
// the page cannot tell them apart and must not try to.
export type LoginResult = 'signed-in' | 'wrong-credentials' | 'failed'

// POST /api/login. 200 means signed in (the session cookie is set by the server),
// 401 means wrong credentials, and everything else, including a network error or a
// reply that is not JSON, is a plain failure with no detail for the page to show.
export async function login(request: LoginRequest, signal?: AbortSignal): Promise<LoginResult> {
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    })
    if (res.status === 200) return 'signed-in'
    if (res.status === 401) return 'wrong-credentials'
    return 'failed'
  } catch {
    return 'failed'
  }
}
