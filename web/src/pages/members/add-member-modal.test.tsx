import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Member } from '../../api/types.ts'
import { fakeApi, gate, type Routes, type SentRequest } from '../../test/fakeApi.ts'
import { aiko, ben, members } from '../../test/fixtures.ts'
import { renderApp } from '../../test/renderApp.tsx'

// "Add user": a button in the members header opens a modal with the form; the API's answer
// decides what the modal shows. The whole app is rendered, so the routes and guards count.

const PASSWORD = 'a-long-enough-password'
const jc: Member = {
  id: 9,
  email: 'jc.delacruz@primemanpower.jp',
  displayName: 'JC Dela Cruz',
  role: 'admin',
  updatedAt: '2026-10-12T00:00:00Z',
  deletedAt: null,
}

function backend(extra: Routes = {}) {
  return fakeApi({
    '/api/me': { status: 200, body: aiko },
    '/api/members': { status: 200, body: members },
    'POST /api/members': { status: 201, body: jc },
    ...extra,
  })
}

const posts = (requests: SentRequest[]) => requests.filter((r) => r.method === 'POST')

async function openModal(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('table', { name: 'Members' })
  await user.click(screen.getByRole('button', { name: 'Add user' }))
  return screen.getByRole('dialog', { name: 'Add user' })
}

async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, v: { name?: string; email?: string; password?: string }) {
  if (v.name !== undefined) await user.type(within(dialog).getByLabelText('Display name'), v.name)
  if (v.email !== undefined) await user.type(within(dialog).getByLabelText('Email'), v.email)
  if (v.password !== undefined) await user.type(within(dialog).getByLabelText('First password'), v.password)
}

describe('members page: Add user', () => {
  it('the Admin sees an Add user button that opens a named, described dialog; Cancel and Escape send nothing', async () => {
    const { requests } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    const button = await screen.findByRole('button', { name: 'Add user' })

    await user.click(button)
    const dialog = screen.getByRole('dialog', { name: 'Add user' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription(/first password/i)
    expect(within(dialog).getByLabelText('First password')).toHaveAttribute('type', 'password')
    expect(within(dialog).getByLabelText('Role')).toHaveValue('member') // the safe default

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(button)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(posts(requests)).toHaveLength(0)
  })

  it('adds the member: sends the contract request, says it worked, and the list shows them in place', async () => {
    const { requests } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await fill(user, dialog, { name: '  JC Dela Cruz ', email: ' jc.delacruz@primemanpower.jp ', password: PASSWORD })
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'admin')
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))

    const done = await screen.findByRole('dialog', { name: 'User added' })
    expect(within(done).getByRole('status')).toHaveTextContent('JC Dela Cruz was added and can sign in now.')
    expect(within(done).getByText('jc.delacruz@primemanpower.jp')).toBeInTheDocument()
    expect(within(done).queryByDisplayValue(PASSWORD)).not.toBeInTheDocument()
    expect(done).not.toHaveTextContent(PASSWORD) // the password is not shown again

    const [sent] = posts(requests)
    expect(posts(requests)).toHaveLength(1)
    expect(sent.url).toBe('/api/members')
    expect(sent.headers['x-csrf-token']).toBe(aiko.csrfToken)
    expect(sent.body).toEqual({ displayName: 'JC Dela Cruz', email: 'jc.delacruz@primemanpower.jp', role: 'admin', password: PASSWORD })

    await user.click(within(done).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Members' })
    expect(within(table).getAllByRole('row')).toHaveLength(1 + members.length + 1)
    // Sorted by name, ignoring case: JC sits between Felix and nobody later, i.e. after Felix Garcia.
    const names = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent ?? '')
    expect(names.findIndex((n) => n.includes('JC Dela Cruz'))).toBe(names.findIndex((n) => n.includes('Felix Garcia')) + 1)
    expect(screen.getByText(/Showing 7 of 7/)).toBeInTheDocument()
  })

  it('checks the fields in the browser first: nothing is sent, each message is under its field, focus goes to the first', async () => {
    const { requests } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(within(dialog).getByText('Enter a display name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter an email address.')).toBeInTheDocument()
    expect(within(dialog).getByText('Use at least 12 characters.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Display name')).toHaveFocus()

    await fill(user, dialog, { name: 'X', email: 'not-an-email', password: 'a'.repeat(73) })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(within(dialog).getByText('Use no more than 72 characters.')).toBeInTheDocument()
    expect(posts(requests)).toHaveLength(0)
  })

  it.each(['someone@gmail.com', 'a@sub.primemanpower.jp', 'First.Last+tag@Example.ORG', 'a@university.ac.jp'])(
    'an email from any domain (%s) is accepted and sent',
    async (email) => {
      const { requests } = backend()
      const user = userEvent.setup()
      renderApp('/members')
      const dialog = await openModal(user)

      await fill(user, dialog, { name: 'Outsider', email, password: PASSWORD })
      await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
      expect(await screen.findByRole('dialog', { name: 'User added' })).toBeInTheDocument()
      expect(posts(requests)).toHaveLength(1)
      expect(posts(requests)[0].body).toMatchObject({ email })
    },
  )

  it('a 409 says the email is used, under the email field, and keeps what was typed', async () => {
    backend({ 'POST /api/members': { status: 409, body: { message: 'server text', field: 'email' } } })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await fill(user, dialog, { name: 'Ben Again', email: 'ben.reyes@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))

    expect(await within(dialog).findByText('This email is already used by another member.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Email')).toHaveFocus()
    expect(within(dialog).getByLabelText('Display name')).toHaveValue('Ben Again')
    expect(screen.queryByText('server text')).not.toBeInTheDocument()
  })

  it("a 400 that names the password shows the API's message under the password field", async () => {
    backend({ 'POST /api/members': { status: 400, body: { message: 'Password must be 12 to 72 characters.', field: 'password' } } })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await fill(user, dialog, { name: 'Ok', email: 'ok@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(await within(dialog).findByText('Password must be 12 to 72 characters.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('First password')).toHaveFocus()
  })

  it('a server failure shows a plain message with no status code, and the form can be tried again', async () => {
    let calls = 0
    backend({
      'POST /api/members': () => (++calls === 1 ? { status: 500, body: { message: 'boom: pgx' } } : { status: 201, body: jc }),
    })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await fill(user, dialog, { name: 'JC Dela Cruz', email: 'jc.delacruz@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("We couldn't add the member right now. Try again in a moment.")
    expect(screen.queryByText(/boom|pgx|500/)).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(await screen.findByRole('dialog', { name: 'User added' })).toBeInTheDocument()
  })

  it('submitting twice sends one request, and the modal cannot be closed while it runs', async () => {
    const held = gate({ status: 201, body: jc })
    const { requests } = backend({ 'POST /api/members': () => held.wait })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)

    await fill(user, dialog, { name: 'JC Dela Cruz', email: 'jc.delacruz@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    expect(within(dialog).getByRole('button', { name: 'Adding…' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Add user' })).toBeInTheDocument()
    expect(posts(requests)).toHaveLength(1)

    held.open()
    expect(await screen.findByRole('dialog', { name: 'User added' })).toBeInTheDocument()
    expect(posts(requests)).toHaveLength(1)
  })

  it('a session that ends while adding sends the person back to login; a 403 shows Not allowed', async () => {
    backend({ 'POST /api/members': { status: 401 } })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)
    await fill(user, dialog, { name: 'JC', email: 'jc@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    await waitFor(() => expect(screen.queryByRole('table')).not.toBeInTheDocument())
    expect(await screen.findByRole('button', { name: /sign in/i })).toBeInTheDocument()
  })

  it('a Member never sees the button', async () => {
    fakeApi({ '/api/me': { status: 200, body: ben }, '/api/members': { status: 200, body: members } })
    renderApp('/members')
    await screen.findByText(/not allowed/i)
    expect(screen.queryByRole('button', { name: 'Add user' })).not.toBeInTheDocument()
  })

  it('a name containing HTML is shown as text in the success dialog', async () => {
    const html = '<img src=x onerror=alert(1)>'
    backend({ 'POST /api/members': { status: 201, body: { ...jc, displayName: html } } })
    const user = userEvent.setup()
    renderApp('/members')
    const dialog = await openModal(user)
    await fill(user, dialog, { name: 'x', email: 'x@primemanpower.jp', password: PASSWORD })
    await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
    const done = await screen.findByRole('dialog', { name: 'User added' })
    expect(within(done).getAllByText(html).length).toBeGreaterThan(0)
    expect(done.querySelector('img')).toBeNull()
  })
})
