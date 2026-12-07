// A pretend Go API for looking at the signed-in screens before the real endpoints exist.
//
// DEVELOPMENT ONLY. It is a Vite plugin that is added only by `npm run dev:mock`
// (`vite --mode mock`): it is not in `npm run dev`, not in `npm run build` and not in
// the tests. It does NOT check passwords and it is NOT security: it exists so the Member
// and Admin dashboards can be seen and clicked through. The real login, sessions and
// authorization belong to the Go backend (design memo section 6).
//
// It answers the same URLs and statuses as the contracts in issue #7 and issue #12:
//   POST   /api/login                 200 and a session cookie for a known ACTIVE email (any non-empty
//                                     password), else 401 (a deleted member gets the same 401)
//   POST   /api/logout                204 and an expired cookie (UC2); 401 without a session; 403 without the
//                                     X-CSRF-Token header mock-csrf-<your user id>; ends the session for this browser
//   GET    /api/me                    200 with the signed-in user, or 401 without a valid session
//   GET    /api/members               200 with the ACTIVE members for an Admin, 403 for a Member, 401 without a session
//   GET    /api/members?status=deleted  the same, for the soft-deleted members only (400 for another status)
//   PATCH  /api/members/{id}          UC5, UC6: JSON { displayName?, email?, role? }, at least one field.
//                                     200 with the updated member; 400 invalid (the body names the field);
//                                     401; 403; 404; 409 email used by another ACTIVE member
//   DELETE /api/members/{id}          UC7: soft delete. 204; 400 (non-numeric id); 401; 403 (an Admin deleting
//                                     themselves too); 404 (no such member, or already deleted)
//   POST   /api/members/{id}/restore  UC8: 200 with the restored member; 400; 401; 403; 404 (not deleted);
//                                     409 (the email is now used by an active member)
//   DELETE /api/members/{id}/permanent  UC9: removes a DELETED member for good. 204; 400; 401; 403; 404 (no such
//                                     member, or not deleted: an active member must be deleted first, R6)
// The three changes need the header X-CSRF-Token: mock-csrf-<your user id>, else 403, like the real API.
// Rules kept: R1 (an Admin cannot change their own role to a different one: 403), R3 (email unique,
// any letter case, among ACTIVE members only), R4 (the role is read on every request), R5 (an Admin
// cannot delete themselves). Deleting a member ends their session: their next request gets 401.
// The data lives in memory and resets when the dev server restarts.
// To see a 409 on restore: change Gina's email to ivan.ramos@example.com, then restore Ivan.
// Any other /api path falls through to the real Go server through the normal proxy.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

type MockUser = {
  id: number
  email: string
  displayName: string
  role: 'member' | 'admin'
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  sessionsRevokedAt: number // ms; a session issued at or before this time is no longer valid
}

type Seed = Omit<MockUser, 'deletedAt' | 'sessionsRevokedAt'> & { deletedAt?: string }

const SEED: Seed[] = [
  { id: 1, email: 'aiko.tanaka@example.com', displayName: 'Aiko Tanaka', role: 'admin', createdAt: '2026-10-01T03:00:00Z', updatedAt: '2026-10-08T03:00:00Z' },
  { id: 2, email: 'ben.reyes@example.com', displayName: 'Ben Reyes', role: 'member', createdAt: '2026-10-07T03:00:00Z', updatedAt: '2026-10-07T03:00:00Z' },
  { id: 3, email: 'carla.santos@example.com', displayName: 'Carla Santos', role: 'member', createdAt: '2026-10-06T03:00:00Z', updatedAt: '2026-10-06T03:00:00Z' },
  { id: 4, email: 'diego.mendoza@example.com', displayName: 'Diego Mendoza', role: 'admin', createdAt: '2026-09-28T03:00:00Z', updatedAt: '2026-10-05T03:00:00Z' },
  { id: 5, email: 'emi.sato@example.com', displayName: 'Emi Sato', role: 'member', createdAt: '2026-10-02T03:00:00Z', updatedAt: '2026-10-02T03:00:00Z' },
  { id: 6, email: 'felix.garcia@example.com', displayName: 'Felix Garcia', role: 'member', createdAt: '2026-09-30T03:00:00Z', updatedAt: '2026-09-30T03:00:00Z' },
  { id: 7, email: 'gina.cruz@example.com', displayName: 'Gina Cruz', role: 'member', createdAt: '2026-10-03T03:00:00Z', updatedAt: '2026-10-03T03:00:00Z' },
  { id: 8, email: 'hana.kim@example.com', displayName: 'Hana Kim', role: 'member', createdAt: '2026-09-25T03:00:00Z', updatedAt: '2026-10-04T03:00:00Z', deletedAt: '2026-10-04T03:00:00Z' },
  { id: 9, email: 'ivan.ramos@example.com', displayName: 'Ivan Ramos', role: 'member', createdAt: '2026-09-26T03:00:00Z', updatedAt: '2026-10-06T03:00:00Z', deletedAt: '2026-10-06T03:00:00Z' },
]

const USERS: MockUser[] = SEED.map((u) => ({ ...u, deletedAt: u.deletedAt ?? null, sessionsRevokedAt: 0 }))

const COOKIE = 'mock_session'
const SESSION_MS = 9 * 60 * 60 * 1000 // memo rule R2: 9 hours
const LIST_DELAY_MS = 400 // long enough to see the loading skeleton
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMAIL_MAX = 254
const NAME_MAX = 100

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  res.statusCode = status
  if (body !== undefined) res.setHeader('Content-Type', 'application/json')
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
  res.end(body === undefined ? undefined : JSON.stringify(body))
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > 10_000) req.destroy() // a login body is tiny
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(data))
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

// The cookie is "<user id>.<expiry in ms>". Returns the user, or null for no or an expired session,
// for a deleted member, and for a session that began before the member was deleted.
function sessionUser(req: IncomingMessage): { user: MockUser; expiresAt: number } | null {
  const raw = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))
  if (!raw) return null
  const [id, expiry] = raw.slice(COOKIE.length + 1).split('.')
  const expiresAt = Number(expiry)
  const user = USERS.find((u) => u.id === Number(id))
  if (!user || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null
  if (user.deletedAt !== null || expiresAt - SESSION_MS <= user.sessionsRevokedAt) return null
  return { user, expiresAt }
}

const publicMember = ({ id, email, displayName, role, updatedAt, deletedAt }: MockUser) => ({
  id,
  email,
  displayName,
  role,
  updatedAt,
  deletedAt,
})

const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase() // R3: any letter case

// Checks a PATCH body the way the Go API does. Returns the clean changes, or the 400 body.
type Changes = { displayName?: string; email?: string; role?: 'member' | 'admin' }
function checkChanges(body: unknown): { changes: Changes } | { problem: { message: string; field?: string } } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { problem: { message: 'The request body is not valid.' } }
  const v = body as Record<string, unknown>
  const keys = Object.keys(v)
  if (keys.length === 0) return { problem: { message: 'Send at least one field to change.' } }
  if (keys.some((k) => !['displayName', 'email', 'role'].includes(k))) {
    return { problem: { message: 'Only the display name, email and role can be changed.' } }
  }
  const changes: Changes = {}
  if ('displayName' in v) {
    const name = typeof v.displayName === 'string' ? v.displayName.trim() : ''
    if (!name || [...name].length > NAME_MAX) {
      return { problem: { message: `The display name must be 1 to ${NAME_MAX} characters.`, field: 'displayName' } }
    }
    changes.displayName = name
  }
  if ('email' in v) {
    const email = v.email
    if (typeof email !== 'string' || !EMAIL_SHAPE.test(email) || email.length > EMAIL_MAX) {
      return { problem: { message: 'Enter a valid email address.', field: 'email' } }
    }
    changes.email = email
  }
  if ('role' in v) {
    if (v.role !== 'member' && v.role !== 'admin') return { problem: { message: 'The role must be member or admin.', field: 'role' } }
    changes.role = v.role
  }
  return { changes }
}

export function mockApi(): Plugin {
  return {
    name: 'mock-api',
    apply: 'serve', // never part of a build
    configureServer(server) {
      server.config.logger.info(
        '\n  MOCK API is on (npm run dev:mock). Sign in as aiko.tanaka@example.com (Admin) or\n' +
          '  ben.reyes@example.com (Member) with any password. Not real authentication.\n',
      )

      server.middlewares.use(async (req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://localhost').pathname
        const method = req.method ?? 'GET'

        if (method === 'POST' && path === '/api/login') {
          const body = (await readJson(req)) as { email?: unknown; password?: unknown } | null
          const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
          const password = typeof body?.password === 'string' ? body.password : ''
          const user = USERS.find((u) => u.email.toLowerCase() === email && u.deletedAt === null)
          // The same answer for an unknown email and for no password, as the real API must give.
          if (!user || !password) return send(res, 401, { message: 'Email or password is incorrect.' })
          const expiresAt = Date.now() + SESSION_MS
          return send(res, 200, {}, {
            'Set-Cookie': `${COOKIE}=${user.id}.${expiresAt}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`,
          })
        }

        if (method === 'POST' && path === '/api/logout') {
          const session = sessionUser(req)
          if (!session) return send(res, 401, { message: 'You are not signed in.' })
          if (req.headers['x-csrf-token'] !== `mock-csrf-${session.user.id}`) return send(res, 403, { message: 'You are not allowed to do that.' })
          // The mock session is the cookie itself, so dropping the cookie ends it.
          return send(res, 204, undefined, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` })
        }

        if (method === 'GET' && path === '/api/me') {
          const session = sessionUser(req)
          if (!session) return send(res, 401, { message: 'Not signed in.' })
          const { user, expiresAt } = session
          return send(res, 200, {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            role: user.role,
            createdAt: user.createdAt,
            csrfToken: `mock-csrf-${user.id}`,
            sessionExpiresAt: new Date(expiresAt).toISOString(),
          })
        }

        if (method === 'GET' && path === '/api/members') {
          const session = sessionUser(req)
          if (!session) return send(res, 401, { message: 'Not signed in.' })
          if (session.user.role !== 'admin') return send(res, 403, { message: 'Not allowed.' })
          const status = new URL(req.url ?? '/', 'http://localhost').searchParams.get('status')
          if (status !== null && status !== 'deleted') return send(res, 400, { message: 'Unknown status.' })
          await sleep(LIST_DELAY_MS)
          const wanted = status === 'deleted'
          return send(res, 200, USERS.filter((u) => (u.deletedAt !== null) === wanted).map(publicMember))
        }

        // The three changes: PATCH and DELETE /api/members/{id}, POST /api/members/{id}/restore.
        const target = path.match(/^\/api\/members\/([^/]+?)(\/restore|\/permanent)?$/)
        const isChange =
          target !== null &&
          ((target[2] === undefined && (method === 'PATCH' || method === 'DELETE')) ||
            (target[2] === '/restore' && method === 'POST') ||
            (target[2] === '/permanent' && method === 'DELETE'))
        if (target && isChange) {
          const session = sessionUser(req)
          if (!session) return send(res, 401, { message: 'Not signed in.' })
          const actor = session.user
          // Role, then CSRF token: both 403, and nothing changes in either case.
          if (actor.role !== 'admin') return send(res, 403, { message: 'Not allowed.' })
          if (req.headers['x-csrf-token'] !== `mock-csrf-${actor.id}`) return send(res, 403, { message: 'Not allowed.' })
          if (!/^\d{1,15}$/.test(target[1])) return send(res, 400, { message: 'That member id is not valid.' })
          const id = Number(target[1])
          const user = USERS.find((u) => u.id === id)

          if (method === 'PATCH') {
            const checked = checkChanges(await readJson(req))
            if ('problem' in checked) return send(res, 400, checked.problem)
            const { changes } = checked
            if (!user || user.deletedAt !== null) return send(res, 404, { message: 'Member not found.' })
            // R1: an Admin cannot change their own role (the same role is not a change).
            if (changes.role !== undefined && user.id === actor.id && changes.role !== user.role) {
              return send(res, 403, { message: 'Not allowed.' })
            }
            if (changes.email !== undefined) {
              const email = changes.email
              if (USERS.some((u) => u.id !== user.id && u.deletedAt === null && sameEmail(u.email, email))) {
                return send(res, 409, { message: 'This email is already used by another member.', field: 'email' })
              }
            }
            Object.assign(user, changes, { updatedAt: new Date().toISOString() })
            return send(res, 200, publicMember(user))
          }

          if (target[2] === '/permanent') {
            // R6: only a member who is already deleted can be removed for good.
            if (!user || user.deletedAt === null) return send(res, 404, { message: 'Member not found.' })
            USERS.splice(USERS.indexOf(user), 1)
            return send(res, 204)
          }

          if (method === 'DELETE') {
            if (user && user.id === actor.id) return send(res, 403, { message: 'Not allowed.' }) // R5
            if (!user || user.deletedAt !== null) return send(res, 404, { message: 'Member not found.' })
            const now = Date.now()
            user.deletedAt = new Date(now).toISOString()
            user.sessionsRevokedAt = now // their next request gets 401
            return send(res, 204)
          }

          // POST .../restore
          if (!user || user.deletedAt === null) return send(res, 404, { message: 'Member not found.' })
          if (USERS.some((u) => u.id !== user.id && u.deletedAt === null && sameEmail(u.email, user.email))) {
            return send(res, 409, { message: 'This email is now used by an active member.', field: 'email' })
          }
          user.deletedAt = null
          user.updatedAt = new Date().toISOString()
          return send(res, 200, publicMember(user))
        }

        next() // anything else, such as /api/health, goes on to the real Go server
      })
    },
  }
}
