import bcrypt from 'bcryptjs'
import pg from 'pg'

// Shared by the global setup and the scenarios: the accounts the scenarios use, and the reset that
// puts them back to a known state.
//
// The scenarios run against the live database, so they must never touch a real account. Every
// account this suite creates has an email like e2e-<run>-admin@e2e.invalid, and the suite only ever
// creates, changes or deletes rows with an email of that shape (TAG). Everything else in the
// database is left exactly as it is.

export type Account = { email: string; name: string; firstName: string; password: string }

// A LIKE pattern that matches only this suite's accounts (see accounts() for the exact emails).
const TAG = 'e2e-%@e2e.invalid'

export function accounts(): { admin: Account; member: Account } {
  const run = process.env.E2E_RUN
  const admin = process.env.E2E_ADMIN_PASSWORD
  const member = process.env.E2E_MEMBER_PASSWORD
  if (!run || !admin || !member) throw new Error('The e2e run id and passwords are not set: global-setup.ts did not run.')
  return {
    admin: { email: `e2e-${run}-admin@e2e.invalid`, name: `E2E Admin ${run}`, firstName: 'E2E', password: admin },
    member: { email: `e2e-${run}-member@e2e.invalid`, name: `E2E Member ${run}`, firstName: 'E2E', password: member },
  }
}

function databaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL
  if (!url) throw new Error('E2E_DATABASE_URL is not set. See web/e2e/README.md.')
  return url
}

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: databaseUrl() })
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

// Removes this suite's accounts (and so their sessions) and nothing else, including leftovers of an
// earlier run that was stopped half way.
export async function clearData(): Promise<void> {
  await withClient(async (c) => {
    await c.query('BEGIN')
    // deleted_by points at users: only the pointers to our own accounts are cleared.
    await c.query('UPDATE users SET deleted_by = NULL WHERE deleted_by IN (SELECT id FROM users WHERE email LIKE $1)', [TAG])
    await c.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)', [TAG])
    await c.query('DELETE FROM users WHERE email LIKE $1', [TAG])
    await c.query('COMMIT')
  })
}

// Every scenario starts here: this suite's two accounts, as new, and no sessions of theirs. What an
// earlier scenario did to them (a renamed member, a session) cannot change the next one.
export async function resetData(): Promise<void> {
  await clearData()
  const { admin, member } = accounts()
  await withClient(async (c) => {
    for (const [who, role] of [[admin, 'admin'], [member, 'member']] as const) {
      // A real bcrypt hash, so the Go server checks the password exactly as it does for anyone.
      const hash = bcrypt.hashSync(who.password, 10)
      await c.query('INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4)', [who.email, who.name, hash, role])
    }
  })
}

// Sessions of this suite's accounts only; the live database has other people's sessions too.
export async function ownSessions(): Promise<number> {
  return withClient(async (c) =>
    Number((await c.query('SELECT count(*) FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)', [TAG])).rows[0].count),
  )
}

export async function roleOf(email: string): Promise<string> {
  return withClient(async (c) => (await c.query('SELECT role FROM users WHERE email = $1', [email])).rows[0].role)
}

// How many accounts and sessions the database has outside this suite, to show it was left untouched.
export async function othersSnapshot(): Promise<{ users: number; sessions: number }> {
  return withClient(async (c) => ({
    users: Number((await c.query('SELECT count(*) FROM users WHERE email NOT LIKE $1', [TAG])).rows[0].count),
    sessions: Number((await c.query('SELECT count(*) FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email NOT LIKE $1)', [TAG])).rows[0].count),
  }))
}
