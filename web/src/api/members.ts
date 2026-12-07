import { isRole } from './me.ts'
import type { Member } from './types.ts'

export type MembersResult =
  | { kind: 'ok'; members: Member[] }
  | { kind: 'unauthenticated' } // 401: not signed in, or the session expired
  | { kind: 'forbidden' } // 403: signed in, but not an Admin
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

export function parseMember(value: unknown): Member | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  const deletedAt = v.deletedAt
  if (
    typeof v.id !== 'number' ||
    typeof v.email !== 'string' ||
    typeof v.displayName !== 'string' ||
    !isRole(v.role) ||
    typeof v.updatedAt !== 'string' ||
    // The key must be there: null for an active member, a time for a deleted one.
    (deletedAt !== null && typeof deletedAt !== 'string')
  ) {
    return null
  }
  return {
    id: v.id,
    email: v.email,
    displayName: v.displayName,
    role: v.role,
    updatedAt: v.updatedAt,
    deletedAt,
  }
}

// Which list to ask for: the active members (the default) or the soft-deleted ones (UC7).
export type MemberStatus = 'active' | 'deleted'

// GET /api/members (UC4) for the active members, GET /api/members?status=deleted for the
// deleted ones. Admin only: the Go API answers 403 to a Member whatever the screen shows
// (for both lists), and this call turns that into a result the page must handle.
export async function getMembers(
  signal?: AbortSignal,
  options: { status?: MemberStatus } = {},
): Promise<MembersResult> {
  try {
    const url = options.status === 'deleted' ? '/api/members?status=deleted' : '/api/members'
    const res = await fetch(url, { signal })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status !== 200) return { kind: 'failed' }
    const body: unknown = await res.json()
    if (!Array.isArray(body)) return { kind: 'failed' }
    const members = body.map(parseMember)
    // One malformed row makes the whole reply untrustworthy: show an error, not a partial list.
    if (members.some((m) => m === null)) return { kind: 'failed' }
    return { kind: 'ok', members: members as Member[] }
  } catch {
    return { kind: 'failed' }
  }
}
