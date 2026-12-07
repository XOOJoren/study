import { readProblem, type ApiProblem } from './apiError.ts'
import { parseMember } from './members.ts'
import type { Member, MemberChanges } from './types.ts'

export type UpdateMemberResult =
  | { kind: 'ok'; member: Member }
  | { kind: 'unauthenticated' } // 401: not signed in, or the session expired
  | { kind: 'forbidden' } // 403: not an Admin, a wrong CSRF token, or an Admin changing their own role (R1)
  | { kind: 'notFound' } // 404: no such member, or the member was deleted meanwhile
  | { kind: 'conflict' } // 409: the email is already used by another member (R3)
  | ({ kind: 'invalid' } & ApiProblem) // 400: a value was refused, and the body names the field
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

// PATCH /api/members/{id} (UC5, UC6). `changes` holds only the fields that changed. The
// CSRF token comes from GET /api/me. The Go API checks the role, the token and every
// value again; this call only turns its answer into a result the page must handle.
export async function updateMember(
  id: number,
  changes: MemberChanges,
  csrfToken: string,
  signal?: AbortSignal,
): Promise<UpdateMemberResult> {
  try {
    const res = await fetch(`/api/members/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(changes),
      signal,
    })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status === 404) return { kind: 'notFound' }
    if (res.status === 409) return { kind: 'conflict' }
    if (res.status === 400) return { kind: 'invalid', ...(await readProblem(res)) }
    if (res.status !== 200) return { kind: 'failed' }
    const member = parseMember(await res.json())
    return member ? { kind: 'ok', member } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
