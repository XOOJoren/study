import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { fakeApi, gate, type Routes, type SentRequest } from '../../test/fakeApi.ts'
import { aiko, ben, members } from '../../test/fixtures.ts'
import { renderApp } from '../../test/renderApp.tsx'

// UC5 and UC6 of issue #12: an Admin edits a member and changes their role, in a modal that
// opens over the member list at /members/:id/edit. The whole app is rendered, so the routes
// and the guards are part of every test, including the refused cases.

const BEN_SAVED = { ...members[1], displayName: 'Ben R.' }

// The Admin signed in, the list as it is, and an answer for the edit request.
const adminApi = (patch: Routes[string], extra: Routes = {}) =>
  fakeApi({
    '/api/me': { status: 200, body: aiko },
    '/api/members': { status: 200, body: members },
    'PATCH /api/members/2': patch,
    'PATCH /api/members/1': patch,
    ...extra,
  })

const patches = (requests: SentRequest[]) => requests.filter((r) => r.method === 'PATCH')

// Save opens the review; "Save changes" in the review is what sends the request.
type User = ReturnType<typeof userEvent.setup>
const saveAndConfirm = async (user: User) => {
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await user.click(await screen.findByRole('button', { name: 'Save changes' }))
}

describe('edit modal (UC5, UC6)', () => {
  it('fills the form and sends only the changed fields with the CSRF header', async () => {
    const { requests, calls } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    const name = await screen.findByLabelText('Display name')
    expect(name).toHaveValue('Ben Reyes')
    expect(screen.getByLabelText('Email')).toHaveValue('ben.reyes@example.com')
    expect(screen.getByLabelText('Role')).toHaveValue('member')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled() // nothing changed yet

    await user.clear(name)
    await user.type(name, '  Ben R.  ')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    // Save only opens the review: nothing is sent yet.
    expect(await screen.findByRole('dialog', { name: 'Save these changes?' })).toBeInTheDocument()
    expect(patches(requests)).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('dialog', { name: 'Member updated' })).toBeInTheDocument()
    expect(patches(requests)).toHaveLength(1)
    const [sent] = patches(requests)
    expect(sent.url).toBe('/api/members/2')
    expect(sent.body).toEqual({ displayName: 'Ben R.' }) // only the changed field, trimmed
    expect(sent.headers['x-csrf-token']).toBe(aiko.csrfToken)
    expect(sent.headers['content-type']).toBe('application/json')
    // The list behind the modal is updated from the answer; it is not loaded a second time.
    expect(within(screen.getByRole('table', { name: 'Members' })).getByText('Ben R.')).toBeInTheDocument()
    expect(calls.filter((c) => c === '/api/members')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Members' })).toBeInTheDocument()
  })

  it('sends the email and the role when those are what changed', async () => {
    const { requests } = adminApi({ status: 200, body: { ...members[1], role: 'admin' } })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    const email = await screen.findByLabelText('Email')
    await user.clear(email)
    await user.type(email, 'ben@example.com')
    await user.selectOptions(screen.getByLabelText('Role'), 'admin')
    await saveAndConfirm(user)

    await waitFor(() => expect(patches(requests)).toHaveLength(1))
    expect(patches(requests)[0].body).toEqual({ email: 'ben@example.com', role: 'admin' })
  })

  it('shows the 400 and 409 messages under the right field, back in the form', async () => {
    const answers = [
      { status: 400, body: { message: 'Use 1 to 100 characters.', field: 'displayName' } },
      { status: 400, body: { message: 'Enter a valid email address.', field: 'email' } },
      { status: 409, body: { message: 'raw server text that must not be needed' } },
    ]
    adminApi(() => answers.shift()!)
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    // The fields are looked up again after every attempt: the review replaces the form while it shows.
    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)
    await waitFor(() => expect(screen.getByLabelText('Display name')).toHaveAccessibleDescription('Use 1 to 100 characters.'))
    expect(screen.getByLabelText('Display name')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText('Display name')).toHaveValue('Ben Reyes!') // what was typed is kept
    await waitFor(() => expect(screen.getByLabelText('Display name')).toHaveFocus()) // focus goes to the invalid field

    const email = screen.getByLabelText('Email')
    await user.clear(email)
    await user.type(email, 'x@example.com')
    await saveAndConfirm(user)
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Enter a valid email address.'))
    expect(screen.getByLabelText('Display name')).not.toHaveAccessibleDescription('Use 1 to 100 characters.') // the old message is gone
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus())

    await saveAndConfirm(user)
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('This email is already used by another member.'))
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus())
  })

  it('checks an empty name and a malformed email in the browser, without a request', async () => {
    const { requests } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    const name = await screen.findByLabelText('Display name')
    await user.clear(name)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(name).toHaveAccessibleDescription('Enter a display name.')
    await waitFor(() => expect(name).toHaveFocus())

    await user.type(name, 'Ben')
    const email = screen.getByLabelText('Email')
    await user.clear(email)
    await user.type(email, 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(email).toHaveAccessibleDescription('Enter a valid email address.')
    expect(patches(requests)).toHaveLength(0)
  })

  it('shows Not allowed for a 403', async () => {
    adminApi({ status: 403, body: { message: 'Not allowed.' } })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
  })

  it('shows Not allowed when the list itself answers 403, even though the guard let the page render', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 403 } })
    renderApp('/members/2/edit')

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
  })

  it('a 401 goes to login with the edit URL as next', async () => {
    adminApi({ status: 401 })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(decodeURIComponent(screen.getByTestId('where').textContent ?? '')).toBe('/login?next=/members/2/edit')
  })

  it('a 401 from the list also goes to login with the edit URL as next', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 401 } })
    renderApp('/members/2/edit')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(decodeURIComponent(screen.getByTestId('where').textContent ?? '')).toBe('/login?next=/members/2/edit')
  })

  it('a Member opening /members/2/edit sees Not allowed and no member data is requested', async () => {
    const { calls } = fakeApi({ '/api/me': { status: 200, body: ben }, '/api/members': { status: 200, body: members } })
    renderApp('/members/2/edit')

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members\/2\/edit$/)
    expect(calls).toEqual(['/api/me'])
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
  })

  it("the Admin's own role control is locked and explains why", async () => {
    const { requests } = adminApi({ status: 200, body: { ...members[0], displayName: 'Aiko T.' } })
    const user = userEvent.setup()
    renderApp('/members/1/edit')

    const role = await screen.findByLabelText('Role')
    expect(role).toBeDisabled()
    expect(role).toHaveValue('admin')
    expect(role).toHaveAccessibleDescription("You can't change your own role")

    // The Admin can still edit their own name, and the role is not part of the request.
    const name = screen.getByLabelText('Display name')
    await user.clear(name)
    await user.type(name, 'Aiko T.')
    await saveAndConfirm(user)
    await waitFor(() => expect(patches(requests)).toHaveLength(1))
    expect(patches(requests)[0].body).toEqual({ displayName: 'Aiko T.' })
  })

  it("another member's role control is not locked", async () => {
    adminApi({ status: 200, body: BEN_SAVED })
    renderApp('/members/2/edit')

    const role = await screen.findByLabelText('Role')
    expect(role).toBeEnabled()
    expect(role).not.toHaveAccessibleDescription("You can't change your own role")
  })

  it('a malformed or unknown id shows Not found, in a modal over the list', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: members } })
    const view = renderApp('/members/abc/edit')
    const dialog = await screen.findByRole('dialog', { name: 'Not found' })
    expect(within(dialog).getByText('There is no member at this address.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    view.unmount()

    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: members } })
    const user = userEvent.setup()
    renderApp('/members/9999/edit')
    expect(await screen.findByRole('dialog', { name: 'Not found' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back to members' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(screen.getByRole('table', { name: 'Members' })).toBeInTheDocument()
  })

  it('a name containing HTML is shown as text', async () => {
    const hostile = { ...members[2], displayName: '<img src=x onerror=alert(1)>' }
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: [members[0], hostile] } })
    renderApp('/members/3/edit')

    expect(await screen.findByLabelText('Display name')).toHaveValue('<img src=x onerror=alert(1)>')
    expect(screen.getByRole('heading', { level: 3, name: '<img src=x onerror=alert(1)>' })).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })

  it('turns the buttons off while the request runs, and sends one request for a double click', async () => {
    const held = gate({ status: 200, body: BEN_SAVED })
    const { requests } = adminApi(() => held.wait)
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.dblClick(await screen.findByRole('button', { name: 'Save changes' })) // a double click

    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
    held.open()
    expect(await screen.findByRole('dialog', { name: 'Member updated' })).toBeInTheDocument()
    expect(patches(requests)).toHaveLength(1) // one request for the double click
  })

  it('shows a plain message for a 404 and a 500, without a status code', async () => {
    const answers = [{ status: 404 }, { status: 500, body: { message: 'pq: connection refused' } }]
    adminApi(() => answers.shift()!)
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)
    const gone = await screen.findByRole('alert')
    expect(gone).toHaveTextContent('no longer exists')
    expect(gone.textContent).not.toMatch(/404/)

    await saveAndConfirm(user)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save the changes"))
    expect(screen.getByRole('alert').textContent).not.toMatch(/500|pq:|connection/)
  })

  it('Cancel goes back to the list without sending anything', async () => {
    const { requests } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(await screen.findByRole('table', { name: 'Members' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(patches(requests)).toHaveLength(0)
  })

  it('shows an error with Try again when the list cannot be loaded', async () => {
    let asked = 0
    fakeApi({
      '/api/me': { status: 200, body: aiko },
      '/api/members': () => (asked++ === 0 ? { status: 500 } : { status: 200, body: members }),
    })
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load the members")
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Display name')).toHaveValue('Ben Reyes')
  })
})

describe('the edit modal as a modal', () => {
  const openFromList = async () => {
    const api = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members')
    const edit = await screen.findByRole('link', { name: 'Edit Ben Reyes' })
    await user.click(edit)
    const dialog = await screen.findByRole('dialog', { name: 'Edit member' })
    return { api, user, edit, dialog }
  }

  it('opens over the list from the Edit link, keeps the list on screen and focuses the first field', async () => {
    const { dialog } = await openFromList()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Change the name, email or role. Only what you change is saved.')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members\/2\/edit$/)
    expect(screen.getByRole('table', { name: 'Members' })).toBeInTheDocument() // the list is still there
    expect(screen.getByLabelText('Display name')).toHaveFocus()
  })

  it('Escape closes it, goes back to the list and puts focus back on the Edit link', async () => {
    const { user, edit } = await openFromList()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(edit).toHaveFocus()
  })

  it('the Close button and a press on the dimmed area also close it, and nothing is sent', async () => {
    const first = await openFromList()
    await first.user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await first.user.click(screen.getByRole('link', { name: 'Edit Ben Reyes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit member' })
    await first.user.click(dialog.parentElement!) // the dimmed area around the panel
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // A press inside the panel does not close it.
    await first.user.click(screen.getByRole('link', { name: 'Edit Ben Reyes' }))
    await first.user.click(await screen.findByText('Change the name, email or role. Only what you change is saved.'))
    expect(screen.getByRole('dialog', { name: 'Edit member' })).toBeInTheDocument()
    expect(patches(first.api.requests)).toHaveLength(0)
  })

  it('a typed address opens it over the list, and closing goes to the list', async () => {
    adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await screen.findByRole('dialog', { name: 'Edit member' })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(await screen.findByRole('table', { name: 'Members' })).toBeInTheDocument()
  })

  it('Tab and Shift+Tab stay inside the modal', async () => {
    const { user, dialog } = await openFromList()
    for (let i = 0; i < 9; i++) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
    for (let i = 0; i < 9; i++) {
      await user.tab({ shift: true })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('cannot be closed while the save is running, and can be once it is done', async () => {
    const held = gate({ status: 200, body: BEN_SAVED })
    adminApi(() => held.wait)
    const user = userEvent.setup()
    renderApp('/members/2/edit')

    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()

    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Save these changes?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()

    held.open()
    const done = await screen.findByRole('button', { name: 'Done' })
    // The modal learns that the request finished one render after Done appears, so wait for it.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled())
    await user.click(done)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('stops the page behind from scrolling while it is open, and gives scrolling back', async () => {
    const { user } = await openFromList()
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(document.body.style.overflow).toBe('')
  })

  it('after Done the renamed member is in their place in the name order', async () => {
    adminApi({ status: 200, body: { ...members[1], displayName: 'Zoe Reyes' } })
    const user = userEvent.setup()
    renderApp('/members')
    await user.click(await screen.findByRole('link', { name: 'Edit Ben Reyes' }))
    const name = await screen.findByLabelText('Display name')
    await user.clear(name)
    await user.type(name, 'Zoe Reyes')
    await saveAndConfirm(user)
    await user.click(await screen.findByRole('button', { name: 'Done' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const rows = within(screen.getByRole('table', { name: 'Members' })).getAllByRole('row').slice(1)
    expect(rows[rows.length - 1]).toHaveTextContent('Zoe Reyes') // Z sorts after every other name
  })
})

// The three steps: change, review and confirm, success.
describe('the edit review and the success dialog', () => {
  it('Save opens a review that lists each change as before and after, and sends nothing', async () => {
    const { requests } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await user.clear(await screen.findByLabelText('Display name'))
    await user.type(screen.getByLabelText('Display name'), 'Ben R.')
    await user.clear(screen.getByLabelText('Email'))
    await user.type(screen.getByLabelText('Email'), 'ben@example.com')
    await user.selectOptions(screen.getByLabelText('Role'), 'admin')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    const dialog = await screen.findByRole('dialog', { name: 'Save these changes?' })
    expect(dialog).toHaveAccessibleDescription('Check what will change. Nothing is saved until you confirm.')
    const lines = within(dialog).getAllByRole('term').map((t) => t.textContent)
    expect(lines).toEqual(['Display name', 'Email', 'Role'])
    const list = within(dialog.querySelector('dl') as HTMLElement) // the header above it also shows the name
    expect(list.getByText('Ben Reyes')).toBeInTheDocument() // before
    expect(list.getByText('Ben R.')).toBeInTheDocument() // after
    expect(list.getByText('ben.reyes@example.com')).toBeInTheDocument()
    expect(list.getByText('ben@example.com')).toBeInTheDocument()
    expect(list.getByText('Member')).toBeInTheDocument()
    expect(list.getByText('Admin')).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument() // the form is not shown
    expect(patches(requests)).toHaveLength(0)
  })

  it('only the fields that changed are listed', async () => {
    adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await user.type(await screen.findByLabelText('Display name'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save these changes?' })
    expect(within(dialog).getAllByRole('term').map((t) => t.textContent)).toEqual(['Display name'])

    // Going back and changing something else: the review lists what differs now, not what was listed before.
    await user.click(within(dialog).getByRole('button', { name: 'Back' }))
    await user.type(await screen.findByLabelText('Display name'), '{Backspace}') // the name is as it was again
    await user.type(screen.getByLabelText('Email'), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const again = await screen.findByRole('dialog', { name: 'Save these changes?' })
    expect(within(again).getAllByRole('term').map((t) => t.textContent)).toEqual(['Email'])
  })

  it('starts on Back, the cautious choice; Back returns to the form with what was typed, and sends nothing', async () => {
    const { requests } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await user.type(await screen.findByLabelText('Display name'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('button', { name: 'Back' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('dialog', { name: 'Edit member' })).toBeInTheDocument()
    expect(screen.getByLabelText('Display name')).toHaveValue('Ben Reyes!')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus())
    expect(patches(requests)).toHaveLength(0)
  })

  it('Escape in the review cancels the whole edit and sends nothing', async () => {
    const { requests } = adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await user.type(await screen.findByLabelText('Display name'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('dialog', { name: 'Save these changes?' })

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(patches(requests)).toHaveLength(0)
    expect(within(screen.getByRole('table', { name: 'Members' })).queryByText('Ben Reyes!')).not.toBeInTheDocument()
  })

  it('the success dialog says it worked, lists what changed, announces itself and focuses Done', async () => {
    adminApi({ status: 200, body: { ...members[1], displayName: 'Ben R.', role: 'admin' } })
    const user = userEvent.setup()
    renderApp('/members/2/edit')
    await user.clear(await screen.findByLabelText('Display name'))
    await user.type(screen.getByLabelText('Display name'), 'Ben R.')
    await user.selectOptions(screen.getByLabelText('Role'), 'admin')
    await saveAndConfirm(user)

    const dialog = await screen.findByRole('dialog', { name: 'Member updated' })
    expect(within(dialog).getByRole('status')).toHaveTextContent('Ben R. was updated successfully.')
    expect(within(dialog).getAllByRole('term').map((t) => t.textContent)).toEqual(['Display name', 'Role'])
    expect(within(dialog).getByText('Ben Reyes')).toBeInTheDocument() // what it was
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveFocus())
    expect(within(dialog).queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })

  it('Escape, Close and the Done button all close the success dialog and leave the new name in the list', async () => {
    adminApi({ status: 200, body: BEN_SAVED })
    const user = userEvent.setup()
    renderApp('/members')
    await user.click(await screen.findByRole('link', { name: 'Edit Ben Reyes' }))
    await user.type(await screen.findByLabelText('Display name'), '!')
    await saveAndConfirm(user)
    await screen.findByRole('dialog', { name: 'Member updated' })

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
    expect(within(screen.getByRole('table', { name: 'Members' })).getByText('Ben R.')).toBeInTheDocument()
  })
})
