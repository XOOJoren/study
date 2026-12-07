import type { Me, Role } from './types.ts'

// What the pages need to know about GET /api/me, and nothing more.
export type MeResult =
  | { kind: 'ok'; me: Me }
  | { kind: 'unauthenticated' } // 401: not signed in, or the session expired
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

export const isRole = (value: unknown): value is Role => value === 'member' || value === 'admin'

// The reply comes from the network, so its shape is checked before the app trusts it.
// A reply that does not match is a failure, never a half-filled user.
export function parseMe(value: unknown): Me | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (
    typeof v.id !== 'number' ||
    typeof v.email !== 'string' ||
    typeof v.displayName !== 'string' ||
    !isRole(v.role) ||
    typeof v.createdAt !== 'string' ||
    typeof v.csrfToken !== 'string' ||
    typeof v.sessionExpiresAt !== 'string'
  ) {
    return null
  }
  return {
    id: v.id,
    email: v.email,
    displayName: v.displayName,
    role: v.role,
    createdAt: v.createdAt,
    csrfToken: v.csrfToken,
    sessionExpiresAt: v.sessionExpiresAt,
  }
}

// GET /api/me (UC3). The browser sends the session cookie by itself.
export async function getMe(signal?: AbortSignal): Promise<MeResult> {
  try {
    const res = await fetch('/api/me', { signal })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status !== 200) return { kind: 'failed' }
    const me = parseMe(await res.json())
    return me ? { kind: 'ok', me } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
