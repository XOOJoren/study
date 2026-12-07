import { readProblem } from './apiError.ts'

export type DeleteMemberResult =
  | { kind: 'ok' } // 204: the member is now deleted
  | { kind: 'unauthenticated' } // 401
  | { kind: 'forbidden' } // 403: not an Admin, a wrong CSRF token, or an Admin deleting themselves (R5)
  | { kind: 'notFound' } // 404: no such member, or already deleted
  | { kind: 'invalid'; message: string } // 400: the id was not a number
  | { kind: 'failed' } // anything else

// DELETE /api/members/{id} (UC7): a soft delete. The member stays in the database and
// can be restored. 204 has no body, so there is nothing to validate on success.
export async function deleteMember(id: number, csrfToken: string, signal?: AbortSignal): Promise<DeleteMemberResult> {
  try {
    const res = await fetch(`/api/members/${id}`, {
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
