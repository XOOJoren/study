import { readProblem, type ApiProblem } from './apiError.ts'
import { parseMember } from './members.ts'
import type { Member, NewMember, NewMemberField } from './types.ts'

export type CreateMemberResult =
  | { kind: 'ok'; member: Member }
  | { kind: 'unauthenticated' } // 401: not signed in, or the session expired
  | { kind: 'forbidden' } // 403: not an Admin, or a wrong CSRF token
  | { kind: 'conflict' } // 409: the email is already used by an active member (R3)
  | ({ kind: 'invalid' } & ApiProblem<NewMemberField>) // 400: a value was refused, and the body names the field
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

const FIELDS = ['displayName', 'email', 'role', 'password']

// POST /api/members ("Add user"). The CSRF token comes from GET /api/me. The Go API checks the
// role, the token and every value again; this call only turns its answer into a result the page
// must handle. The password is sent once and is never kept by the page or put in a result.
export async function createMember(
  input: NewMember,
  csrfToken: string,
  signal?: AbortSignal,
): Promise<CreateMemberResult> {
  try {
    const res = await fetch('/api/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(input),
      signal,
    })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status === 409) return { kind: 'conflict' }
    if (res.status === 400) return { kind: 'invalid', ...(await readProblem<NewMemberField>(res, FIELDS)) }
    if (res.status !== 201) return { kind: 'failed' }
    const member = parseMember(await res.json())
    return member ? { kind: 'ok', member } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
