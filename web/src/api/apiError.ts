import type { MemberField } from './types.ts'

// What a 400 from the Go API says: a message that is already safe to show, and, when the
// problem is one field, which one. Anything missing or of the wrong type is dropped, so
// the page never shows text or a field name it did not expect.
export type ApiProblem<F extends string = MemberField> = { message: string; field?: F }

const FIELDS: readonly string[] = ['displayName', 'email', 'role']
export const GENERIC_INVALID = 'That change was not accepted. Check what you entered and try again.'

// `fields` is the set of field names this call may name (a new member also has a password).
export async function readProblem<F extends string = MemberField>(
  res: Response,
  fields: readonly string[] = FIELDS,
): Promise<ApiProblem<F>> {
  try {
    const body: unknown = await res.json()
    if (typeof body !== 'object' || body === null) return { message: GENERIC_INVALID }
    const v = body as Record<string, unknown>
    const message = typeof v.message === 'string' && v.message.trim() ? v.message : GENERIC_INVALID
    return typeof v.field === 'string' && fields.includes(v.field)
      ? { message, field: v.field as F }
      : { message }
  } catch {
    return { message: GENERIC_INVALID }
  }
}
