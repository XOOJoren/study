// The shapes of the Go API's JSON requests and responses. Each type mirrors what
// the Go handler reads or writes (design memo, section 5); change them together.

// POST /api/login (UC1)
export type LoginRequest = { email: string; password: string }

export type Role = 'member' | 'admin'

// One row of GET /api/members (UC4), and the body of a saved edit (UC5) or a restore (UC8).
export type Member = {
  id: number
  email: string
  displayName: string
  role: Role
  updatedAt: string // ISO 8601
  deletedAt: string | null // ISO 8601 when an Admin soft-deleted the member (UC7), else null
}

// The fields of a member an Admin can name in PATCH /api/members/{id} (UC5, UC6).
export type MemberField = 'displayName' | 'email' | 'role'

// Only the fields that changed are sent; at least one is required.
export type MemberChanges = { displayName?: string; email?: string; role?: Role }

// POST /api/members ("Add user"): all four are required. The password is the first one the Admin
// chooses for the new member; the API stores only its hash and never sends it back.
export type NewMember = { displayName: string; email: string; role: Role; password: string }
export type NewMemberField = MemberField | 'password'

// GET /api/me (UC3): the signed-in user, plus what the browser needs to act as them.
export type Me = {
  id: number
  email: string
  displayName: string
  role: Role
  createdAt: string // ISO 8601
  csrfToken: string // sent as X-CSRF-Token on every request that changes data
  sessionExpiresAt: string // ISO 8601; 9 hours after sign-in (memo rule R2)
}

export type AttendanceRow = {
  id: number
  displayName: string
  checkInAt: string
  checkOutAt: string | null //iso 8601
}

export type CheckInResult = 
| {kind: 'ok'; checkInAt: string} // 201 row is saved and the time the database recorded the check in
| {kind: 'unauthenticated'} // not signed in
| {kind: 'forbidden'} // 403 the csrf token isn't accepted
| {kind: 'failed'} //

export async function checkIn(csrfToken: string, signal?: AbortSignal): Promise<CheckInResult> {
  try {
    const res = await fetch('/api/attendance/check-in', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      signal,
    })
    if (res.status === 401) return { kind: 'unauthenticated' }
    if (res.status === 403) return { kind: 'forbidden' }
    if (res.status !== 201) return { kind: 'failed' }

    // Read the server's reply and look for the check-in time.
    const body: unknown = await res.json()
    const at = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).checkInAt : undefined
    return typeof at === 'string' ? { kind: 'ok', checkInAt: at } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}
 