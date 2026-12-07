import type { AttendanceRow } from './types.ts'

export type AttendanceResult =
  | { kind: 'ok'; rows: AttendanceRow[] }
  | { kind: 'unauthenticated' } // 401
  | { kind: 'forbidden' } // 403: signed in, but not an Admin
  | { kind: 'failed' } // anything else, including a reply that is not what we expect

  // Checks that one item from the server really looks like an attendance
  export function parseAttendanceRow(value: unknown): AttendanceRow | null {
    if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  const checkOutAt = v.checkOutAt
  if (
    typeof v.id !== 'number' ||
    typeof v.displayName !== 'string' ||
    typeof v.checkInAt !== 'string' ||
    // The key must be there: null while checked in, a time once checked out.
    (checkOutAt !== null && typeof checkOutAt !== 'string')
  ) {
    return null
  }
  return { id: v.id, displayName: v.displayName, checkInAt: v.checkInAt, checkOutAt }
  }

   // Asks the server for the attendance list and returns one of the results
  export async function getAttendance(signal?: AbortSignal): Promise<AttendanceResult> {

     // Send the request to the server.
    try {
      const res = await fetch('/api/attendance', {signal})
       // Turn the server's status code into a simple outcome.
      if (res.status === 401) return {kind: 'unauthenticated'} // Not logged in
      if (res.status === 403) return {kind: 'forbidden'} // No permission 
      if (res.status !== 200) return {kind: 'failed'} //Successfully requested but didn't returned

      const body: unknown = await res.json()
      // We expect a list. If it's anything else, something is wrong.
      if (!Array.isArray(body)) return {kind: 'failed'}
      const rows = body.map(parseAttendanceRow)

      // one malformed row makes the whole reply not trusted 
      if (rows.some((r) => r === null)) return { kind: 'failed'}
       // All rows are valid, so it's safe to treat them as real attendance records.
      return { kind: 'ok', rows: rows as AttendanceRow[]}
    } catch {
      return { kind: 'failed'}
    }
  }



