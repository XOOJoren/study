import { readProblem } from './apiError.ts'

export type PermanentDeleteResult =
  | { kind: 'ok' } // 204: the member is gone for good
  | { kind: 'unauthenticated' } // 401
  | { kind: 'forbidden' } // 403: not an Admin, or a wrong CSRF token
  | { kind: 'notFound' } // 404: no such member, or not deleted (an active member must be deleted first, R6)
  | { kind: 'invalid'; message: string } // 400: the id was not a number
  | { kind: 'failed' } // anything else

// DELETE /api/members/{id}/permanent (UC9): removes a member who is already deleted, for good.
// It cannot be undone. 204 has no body, so there is nothing to validate on success.
export async function permanentlyDeleteMember(id: number, csrfToken: string, signal?: AbortSignal): Promise<PermanentDeleteResult> {
  try {
    const res = await fetch(`/api/members/${id}/permanent`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrfToken },
      signal,
    })
    if (res.status === 204) return { kind: 'ok' }
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status === 404) return { kind: 'notFound' }
    if (res.status === 400) return { kind: 'invalid', message: (await readProblem(res)).message }
    return { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
