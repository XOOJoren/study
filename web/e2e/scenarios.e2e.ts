import { expect, test, type Page } from '@playwright/test'
import { accounts, ownSessions, resetData, roleOf, type Account } from './support.ts'

// End-to-end scenarios (issue #19, criterion T2). Each one follows a use case from the design memo
// in a real browser against the real running app: the Go server, PostgreSQL and the React app.
// The names say which use case (UC) and URL test (U) a scenario follows. The refused ones start
// with "Refused:".
//
// They run against the live database. Each run makes its own two accounts (an Admin and a Member,
// e2e-<run>-...@e2e.invalid, random passwords), uses only those, and removes them at the end; no
// real account is read, changed or deleted (see support.ts).

// The passwords are random for each run and only exist once the global setup has run, so the
// accounts are read when a scenario starts, not when this file is loaded.
let admin: Account
let member: Account

// Every scenario starts from the same data: this run's two accounts, as new, and no session of theirs.
test.beforeEach(async () => {
  ;({ admin, member } = accounts())
  await resetData()
})

// Waits for the sign in to finish (the app goes to /profile), so the next step has the session
// cookie; pass `{ succeeds: false }` for a sign in that is meant to fail.
async function signIn(page: Page, who: Pick<Account, 'email' | 'password'>, { succeeds = true } = {}) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password', { exact: true }).fill(who.password)
  await page.getByRole('button', { name: /sign in/i }).click()
  if (succeeds) await page.waitForURL(/\/profile$/)
}

// Sign out takes two steps: the top bar button opens a dialog, and the dialog confirms.
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click()
}

test('UC1, UC3, UC2, U6: a Member signs in, sees their own profile, signs out, and Back shows no member data', async ({ page }) => {
  await signIn(page, member)
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByRole('heading', { name: `Welcome back, ${member.firstName}` })).toBeVisible()
  expect(await ownSessions()).toBe(1)
  // The profile is the signed-in Member's own: the server says who the session belongs to.
  expect((await (await page.request.get('/api/me')).json()).email).toBe(member.email)

  // Open the protected page again as a visit of its own (a different URL, so it is a new history
  // entry and not a reload), so that Back has a real page to return to.
  await page.goto('/profile?visit=2')
  await expect(page.getByRole('heading', { name: `Welcome back, ${member.firstName}` })).toBeVisible()

  await signOut(page)
  await expect(page).toHaveURL(/\/login$/)
  expect(await ownSessions()).toBe(0)

  await page.goBack()
  await expect(page).toHaveURL(/\/login/) // the guard sends the signed-out visitor back to sign in
  await expect(page.getByText(member.email)).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('UC1, UC4: an Admin signs in and opens the member list', async ({ page }) => {
  await signIn(page, admin)
  await expect(page).toHaveURL(/\/profile$/)

  await page.goto('/members')
  const table = page.getByRole('table', { name: 'Members' })
  await expect(table).toBeVisible()
  await expect(table.getByRole('row').filter({ hasText: admin.name })).toHaveCount(1)
  await expect(table.getByRole('row').filter({ hasText: member.name })).toHaveCount(1)
})

test('UC5: an Admin edits a member, and the change shows in the list', async ({ page }) => {
  await signIn(page, admin)
  await page.goto('/members')
  await page.getByRole('link', { name: `Edit ${member.name}` }).click()

  const renamed = `${member.name} renamed`
  await page.getByLabel('Display name').fill(renamed)
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog', { name: 'Save these changes?' }).getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog', { name: 'Member updated' })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()

  const table = page.getByRole('table', { name: 'Members' })
  await expect(table.getByText(renamed)).toBeVisible()
  await page.reload() // the change is in the database, not only on the screen
  await expect(page.getByRole('table', { name: 'Members' }).getByText(renamed)).toBeVisible()
})

test('Refused, UC1: a wrong password shows the generic message and nobody is signed in', async ({ page }) => {
  await signIn(page, { email: member.email, password: 'definitely-not-the-password' }, { succeeds: false })
  const wrongPassword = await page.getByRole('alert').innerText()
  await expect(page).toHaveURL(/\/login$/)
  expect(await ownSessions()).toBe(0)

  // An email that does not exist gets the very same message, so it does not reveal who has an account.
  await signIn(page, { email: 'nobody@e2e.invalid', password: 'definitely-not-the-password' }, { succeeds: false })
  await expect(page.getByRole('alert')).toHaveText(wrongPassword)
  expect(await ownSessions()).toBe(0)
})

test('Refused, UC4, U1: a visitor who is not signed in opens /members, is sent to sign in, and returns after signing in as an Admin', async ({ page }) => {
  await page.goto('/members')
  await expect(page).toHaveURL(/\/login\?next=%2Fmembers$/)
  await expect(page.getByRole('table')).toHaveCount(0)

  await page.getByLabel('Email').fill(admin.email)
  await page.getByLabel('Password', { exact: true }).fill(admin.password)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/members$/)
  await expect(page.getByRole('table', { name: 'Members' })).toBeVisible()
})

test('Refused, UC4, U3: a Member opens /members, sees "Not allowed", and no member data is in the page', async ({ page }) => {
  const listRequests: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/members') listRequests.push(r.method())
  })

  await signIn(page, member)
  await page.goto('/members')
  await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByText(admin.email)).toHaveCount(0)
  expect(listRequests, 'the member list must never be requested for a Member').toEqual([])
})

test('Refused, UC6, R1: an Admin tries to change their own role, is refused, and is still an Admin', async ({ page }) => {
  await signIn(page, admin)
  await page.goto('/members')
  await page.getByRole('link', { name: `Edit ${admin.name}` }).click()
  await expect(page.getByLabel('Role')).toBeDisabled() // the screen does not offer it

  // The screen is only a convenience, so ask the server directly, with a valid session and CSRF token.
  const me = await (await page.request.get('/api/me')).json()
  const refused = await page.request.patch(`/api/members/${me.id}`, {
    data: { role: 'member' },
    headers: { 'X-CSRF-Token': me.csrfToken },
  })
  expect(refused.status()).toBe(403)
  expect(await roleOf(admin.email)).toBe('admin')
  expect((await (await page.request.get('/api/me')).json()).role).toBe('admin')
})
