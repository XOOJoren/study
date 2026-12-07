import { readProblem } from './apiError.ts'
import { parseMember } from './members.ts'
import type { Member } from './types.ts'

export type RestoreMemberResult =
  | { kind: 'ok'; member: Member }
  | { kind: 'unauthenticated' } // 401
  | { kind: 'forbidden' } // 403: not an Admin, or a wrong CSRF token
  | { kind: 'notFound' } // 404: no such member, or not deleted
  | { kind: 'conflict' } // 409: the email is now used by an active member (R3)
  | { kind: 'invalid'; message: string } // 400: the id was not a number
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

// POST /api/members/{id}/restore (UC8). The Go API answers 200 with the restored member.
export async function restoreMember(id: number, csrfToken: string, signal?: AbortSignal): Promise<RestoreMemberResult> {
  try {
    const res = await fetch(`/api/members/${id}/restore`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      signal,
    })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status === 404) return { kind: 'notFound' }
    if (res.status === 409) return { kind: 'conflict' }
    if (res.status === 400) return { kind: 'invalid', message: (await readProblem(res)).message }
    if (res.status !== 200) return { kind: 'failed' }
    const member = parseMember(await res.json())
    return member ? { kind: 'ok', member } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
