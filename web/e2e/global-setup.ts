import { randomBytes } from 'node:crypto'
import { clearData, othersSnapshot, resetData } from './support.ts'

// Runs once before the scenarios and once after them. The scenarios run against the live
// database, so this makes this run's own accounts (tagged e2e-<run>-...@e2e.invalid) with random
// passwords, and at the end removes them. Nothing else in the database is read for any purpose
// other than a before/after count, and nothing else is changed.
export default async function globalSetup() {
  if (!process.env.E2E_DATABASE_URL) throw new Error('E2E_DATABASE_URL is not set. See web/e2e/README.md.')

  process.env.E2E_RUN = randomBytes(3).toString('hex') // 6 characters, in every account of this run
  // 12 to 72 bytes are accepted; 16 random bytes in base64url are 22 characters.
  process.env.E2E_ADMIN_PASSWORD = `e2e-${randomBytes(16).toString('base64url')}`
  process.env.E2E_MEMBER_PASSWORD = `e2e-${randomBytes(16).toString('base64url')}`

  const before = await othersSnapshot()
  await resetData()

  // After the last scenario: remove this run's accounts and check that everyone else's are untouched.
  return async () => {
    await clearData()
    const after = await othersSnapshot()
    console.log(`Other accounts in the database: ${before.users} before, ${after.users} after (sessions of theirs: ${before.sessions} before, ${after.sessions} after).`)
    if (after.users !== before.users) throw new Error('The number of other accounts changed during the run.')
  }
}
