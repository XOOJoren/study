import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Member } from '../../api/types.ts'
import { fakeApi, gate, type Routes, type SentRequest } from '../../test/fakeApi.ts'
import { aiko, ben, deletedMembers, members } from '../../test/fixtures.ts'
import { renderApp } from '../../test/renderApp.tsx'

// UC4 of the design memo: an Admin views the member list. The whole app is rendered, so the
// routes and the guards are part of every test, including the refused cases.

// The number inside the stat tile with this label.
const tile = (label: string) => screen.getByText(label, { selector: 'p' }).nextElementSibling

describe('members page: the Admin dashboard (UC4)', () => {
  it('the Admin sees the table, the counts and the (you) marker', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: members } })
    renderApp('/members')

    const table = await screen.findByRole('table', { name: 'Members' })
    expect(within(table).getAllByRole('row')).toHaveLength(1 + members.length) // header + 6
    expect(tile('Members')).toHaveTextContent('6')
    expect(tile('Admins')).toHaveTextContent('2')
    expect(screen.getByText('Showing 6 of 6')).toBeInTheDocument()

    // (you) is on the signed-in Admin's own row, and only there.
    expect(screen.getAllByText('(you)')).toHaveLength(1)
    const aikoRow = within(table).getByText('Aiko Tanaka').closest('tr')!
    expect(within(aikoRow).getByText('(you)')).toBeInTheDocument()
    expect(within(aikoRow).getByText('Admin')).toBeInTheDocument()
    expect(within(within(table).getByText('Ben Reyes').closest('tr')!).getByText('Member')).toBeInTheDocument()
  })

  it('shows a loading state, then the list', async () => {
    const held = gate({ status: 200, body: members })
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': () => held.wait })
    renderApp('/members')

    expect(await screen.findByText('Loading members')).toBeInTheDocument()
    held.open()
    expect(await screen.findByRole('table', { name: 'Members' })).toBeInTheDocument()
    expect(screen.queryByText('Loading members')).not.toBeInTheDocument()
  })

  it('search filters by name and by email, ignores case and spaces, and shows an empty state', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: members } })
    const user = userEvent.setup()
    renderApp('/members')
    const search = await screen.findByRole('searchbox', { name: 'Search members' })
    const rows = () => within(screen.getByRole('table', { name: 'Members' })).getAllByRole('row').length - 1

    await user.type(search, 'carla')
    expect(rows()).toBe(1)
    expect(screen.getByText('Showing 1 of 6')).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, '  DIEGO.mendoza@ ')
    expect(rows()).toBe(1)

    await user.clear(search)
    await user.type(search, '@example.com')
    expect(rows()).toBe(6)

    await user.clear(search)
    await user.type(search, 'zzz')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'No members match' })).toBeInTheDocument()
    expect(screen.getByText('Showing 0 of 6')).toBeInTheDocument()
  })

  it('a name containing HTML is shown as text and nothing runs', async () => {
    const hostile = { ...members[2], displayName: '<img src=x onerror=alert(1)>' }
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: [members[0], hostile] } })
    renderApp('/members')

    const table = await screen.findByRole('table', { name: 'Members' })
    expect(within(table).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })

  it('an empty list says so', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: [] } })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'No members match' })).toBeInTheDocument()
    expect(screen.getByText('There are no members yet.')).toBeInTheDocument()
  })
})

describe('members page: refused cases (UC4)', () => {
  it('a Member opening /members sees Not allowed, and the list is never requested', async () => {
    const { calls } = fakeApi({ '/api/me': { status: 200, body: ben }, '/api/members': { status: 200, body: members } })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/) // the URL stays where it is
    expect(calls).toEqual(['/api/me']) // memo S1 and U3: no request for Admin data
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Members/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to your profile' })).toHaveAttribute('href', '/profile')
  })

  it('a 403 from the members API shows Not allowed even though the guard let the page render', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 403 } })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('opening /members signed out goes to login and keeps /members as next', async () => {
    const { calls } = fakeApi({ '/api/me': { status: 401 } })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?next=%2Fmembers$/) // memo U1
    expect(calls).not.toContain('/api/members')
  })

  it('a session that ends while the page is open sends the person back to login', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 401 } })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?next=%2Fmembers$/)
  })

  it('an error from the members API shows a generic message without a status code, and Try again recovers', async () => {
    let answers = 0
    fakeApi({
      '/api/me': { status: 200, body: aiko },
      '/api/members': () => (answers++ === 0 ? { status: 500 } : { status: 200, body: members }),
    })
    const user = userEvent.setup()
    renderApp('/members')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("We couldn't load the members")
    expect(alert.textContent).not.toMatch(/500|error|fetch/i)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table', { name: 'Members' })).toBeInTheDocument()
  })

  it('a reply with a malformed row is an error, never a partial list', async () => {
    fakeApi({
      '/api/me': { status: 200, body: aiko },
      '/api/members': { status: 200, body: [members[0], { id: 'x' }] },
    })
    renderApp('/members')

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load the members")
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

// UC7 and UC8 of issue #12: an Admin deletes and restores members from the list.

// A small stand-in for the Go API's data: the two lists change when a delete or a restore
// is accepted, like the real answers would.
function backend(extra: Routes = {}) {
  let active: Member[] = [...members]
  let deleted: Member[] = [...deletedMembers]
  const routes: Routes = {
    '/api/me': { status: 200, body: aiko },
    '/api/members': () => ({ status: 200, body: active }),
    '/api/members?status=deleted': () => ({ status: 200, body: deleted }),
  }
  for (const m of [...members, ...deletedMembers]) {
    routes[`DELETE /api/members/${m.id}`] = () => {
      const gone = active.find((a) => a.id === m.id)
      if (!gone) return { status: 404 }
      active = active.filter((a) => a.id !== m.id)
      deleted = [...deleted, { ...gone, deletedAt: '2026-10-10T12:00:00Z' }]
      return { status: 204 }
    }
    routes[`POST /api/members/${m.id}/restore`] = () => {
      const back = deleted.find((d) => d.id === m.id)
      if (!back) return { status: 404 }
      deleted = deleted.filter((d) => d.id !== m.id)
      active = [...active, { ...back, deletedAt: null }]
      return { status: 200, body: { ...back, deletedAt: null } }
    }
    routes[`DELETE /api/members/${m.id}/permanent`] = () => {
      if (!deleted.some((d) => d.id === m.id)) return { status: 404 } // an active member must be deleted first (R6)
      deleted = deleted.filter((d) => d.id !== m.id)
      return { status: 204 }
    }
  }
  return { ...fakeApi({ ...routes, ...extra }) }
}

const changes = (requests: SentRequest[]) => requests.filter((r) => r.method !== 'GET')
const rowOf = (name: string) => within(screen.getByRole('table')).getByText(name).closest('tr')!

describe('members page: delete and restore (UC7, UC8)', () => {
  it("shows Delete on every row except the Admin's own, which is disabled with the reason", async () => {
    backend()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })

    for (const m of members.slice(1)) {
      expect(screen.getByRole('button', { name: `Delete ${m.displayName}` })).toBeEnabled()
    }
    const own = screen.getByRole('button', { name: 'Delete Aiko Tanaka' })
    expect(own).toBeDisabled()
    expect(own).toHaveAccessibleDescription("You can't delete your own account")
    expect(screen.getAllByRole('button', { name: /^Delete / }).filter((b) => (b as HTMLButtonElement).disabled)).toHaveLength(1)

    // Edit goes to the edit screen of that member, on every row.
    expect(screen.getByRole('link', { name: 'Edit Ben Reyes' })).toHaveAttribute('href', '/members/2/edit')
    expect(screen.getAllByRole('link', { name: /^Edit / })).toHaveLength(members.length)
  })

  it('Delete opens a dialog; Escape cancels; confirming sends DELETE with the CSRF header', async () => {
    const { requests } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    const openButton = await screen.findByRole('button', { name: 'Delete Ben Reyes' })

    // Opens as a real dialog, named and described, with focus inside it on the safe choice.
    await user.click(openButton)
    const dialog = screen.getByRole('dialog', { name: 'Delete Ben Reyes?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('They will no longer be able to sign in. You can restore them later.')
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const confirm = within(dialog).getByRole('button', { name: 'Delete' })
    expect(cancel).toHaveFocus()

    // Tab and Shift+Tab stay inside the dialog.
    await user.tab()
    expect(confirm).toHaveFocus()
    await user.tab()
    expect(cancel).toHaveFocus()
    await user.tab({ shift: true })
    expect(confirm).toHaveFocus()

    // Escape cancels: nothing is sent and focus goes back to the row's Delete button.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(openButton).toHaveFocus()
    expect(changes(requests)).toHaveLength(0)

    // Cancel does the same.
    await user.click(openButton)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(openButton).toHaveFocus()
    expect(changes(requests)).toHaveLength(0)

    // Confirming sends exactly the contract's request.
    await user.click(openButton)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(changes(requests)).toHaveLength(1)
    const [sent] = changes(requests)
    expect(sent.method).toBe('DELETE')
    expect(sent.url).toBe('/api/members/2')
    expect(sent.headers['x-csrf-token']).toBe(aiko.csrfToken)
    expect(sent.body).toBeUndefined()
  })

  it('confirming twice sends one request, and the dialog is busy meanwhile', async () => {
    const held = gate({ status: 204 })
    const { requests } = backend({ 'DELETE /api/members/2': () => held.wait })
    const user = userEvent.setup()
    renderApp('/members')

    await user.click(await screen.findByRole('button', { name: 'Delete Ben Reyes' }))
    const confirm = screen.getByRole('button', { name: 'Delete' })
    await user.dblClick(confirm)
    expect(await screen.findByRole('button', { name: 'Working…' })).toBeDisabled()
    await user.keyboard('{Escape}') // cannot be cancelled while the request runs
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    held.open()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(changes(requests)).toHaveLength(1)
  })

  it('after a delete the member leaves the Active list and appears under Deleted', async () => {
    const { calls } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    expect(calls).not.toContain('/api/members?status=deleted') // not asked for until the Admin switches

    await user.click(screen.getByRole('button', { name: 'Delete Ben Reyes' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    expect(await screen.findByText(/Ben Reyes was deleted/)).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Members' })).queryByText('Ben Reyes')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 5 of 5')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Active members' })).toHaveFocus() // the row's button is gone

    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    const table = await screen.findByRole('table', { name: 'Deleted members' })
    expect(within(table).getByText('Ben Reyes')).toBeInTheDocument()
    expect(within(table).getByText('Hana Kim')).toBeInTheDocument()
    expect(calls).toContain('/api/members?status=deleted')
    expect(within(table).queryByRole('link', { name: /^Edit / })).not.toBeInTheDocument() // restore first
    expect(screen.getByRole('button', { name: 'Deleted' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Restore from the Deleted list sends the restore request and moves the member back', async () => {
    const { requests } = backend()
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await screen.findByRole('table', { name: 'Deleted members' })

    await user.click(screen.getByRole('button', { name: 'Restore Hana Kim' }))

    expect(await screen.findByText(/Hana Kim was restored/)).toBeInTheDocument()
    const [sent] = changes(requests)
    expect(sent.method).toBe('POST')
    expect(sent.url).toBe('/api/members/8/restore')
    expect(sent.headers['x-csrf-token']).toBe(aiko.csrfToken)
    expect(screen.queryByRole('table')).not.toBeInTheDocument() // the deleted list is now empty
    expect(screen.getByRole('heading', { name: 'No deleted members' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Active' }))
    const table = await screen.findByRole('table', { name: 'Members' })
    expect(within(table).getByText('Hana Kim')).toBeInTheDocument()
    expect(screen.getByText('Showing 7 of 7')).toBeInTheDocument()
  })

  it.each([
    ['delete 403', 'DELETE /api/members/2', 'Delete Ben Reyes', 403, /don't have permission/],
    ['delete 404', 'DELETE /api/members/2', 'Delete Ben Reyes', 404, /already deleted or no longer exists/],
    ['delete 500', 'DELETE /api/members/2', 'Delete Ben Reyes', 500, /Something went wrong/],
    ['restore 403', 'POST /api/members/8/restore', 'Restore Hana Kim', 403, /don't have permission/],
    ['restore 404', 'POST /api/members/8/restore', 'Restore Hana Kim', 404, /not deleted any more/],
    ['restore 409', 'POST /api/members/8/restore', 'Restore Hana Kim', 409, /email is now used by an active member/],
    ['restore 500', 'POST /api/members/8/restore', 'Restore Hana Kim', 500, /Something went wrong/],
  ])('shows the 403, 404, 409 and 500 messages without a status code (%s)', async (_name, route, button, status, text) => {
    backend({ [route]: { status, body: { message: 'raw server text, never shown' } } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    if (button.startsWith('Restore')) {
      await user.click(screen.getByRole('button', { name: 'Deleted' }))
      await screen.findByRole('table', { name: 'Deleted members' })
      await user.click(screen.getByRole('button', { name: button }))
    } else {
      await user.click(screen.getByRole('button', { name: button }))
      await user.click(screen.getByRole('button', { name: 'Delete' }))
    }

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(alert.textContent).not.toMatch(new RegExp(`\\b${status}\\b|raw server|error|fetch`, 'i'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a 404 on delete takes the member off the Active list, and a failed delete keeps the row', async () => {
    backend({ 'DELETE /api/members/2': { status: 404 }, 'DELETE /api/members/3': { status: 500 } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })

    await user.click(screen.getByRole('button', { name: 'Delete Carla Santos' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByRole('alert')
    expect(rowOf('Carla Santos')).toBeInTheDocument() // nothing happened: still listed
    expect(screen.getByRole('button', { name: 'Delete Carla Santos' })).toHaveFocus() // focus is back on the row

    await user.click(screen.getByRole('button', { name: 'Delete Ben Reyes' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('Ben Reyes')).not.toBeInTheDocument())
  })

  it('a session that ends during a delete sends the person back to login', async () => {
    backend({ 'DELETE /api/members/2': { status: 401 } })
    const user = userEvent.setup()
    renderApp('/members')

    await user.click(await screen.findByRole('button', { name: 'Delete Ben Reyes' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?next=%2Fmembers$/)
  })

  it('a name containing HTML is shown as text in the dialog and in the Deleted list', async () => {
    const hostile = { ...members[2], displayName: '<img src=x onerror=alert(1)>' }
    backend({ '/api/members': { status: 200, body: [members[0], hostile] }, '/api/members?status=deleted': { status: 200, body: [{ ...hostile, deletedAt: '2026-10-10T12:00:00Z' }] } })
    const user = userEvent.setup()
    renderApp('/members')

    await user.click(await screen.findByRole('button', { name: 'Delete <img src=x onerror=alert(1)>' }))
    expect(screen.getByRole('dialog', { name: 'Delete <img src=x onerror=alert(1)>?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    expect(await screen.findByRole('table', { name: 'Deleted members' })).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(document.querySelector('img')).toBeNull()
  })

  it('shows a message and Try again when the Deleted list cannot be loaded, and Active still works', async () => {
    backend({ '/api/members?status=deleted': { status: 500 } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })

    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load the deleted members")
    await user.click(screen.getByRole('button', { name: 'Active' }))
    expect(await screen.findByRole('table', { name: 'Members' })).toBeInTheDocument()
  })

  it('a Member sees no Delete or Restore control and the Deleted list is never requested', async () => {
    const { calls } = fakeApi({
      '/api/me': { status: 200, body: ben },
      '/api/members': { status: 200, body: members },
      '/api/members?status=deleted': { status: 200, body: deletedMembers },
    })
    renderApp('/members')

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Delete|Restore|Permanently)/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deleted' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Edit / })).not.toBeInTheDocument()
    expect(calls).toEqual(['/api/me']) // neither list was requested
  })

  it('a Member on their own profile sees none of it either', async () => {
    const { calls } = fakeApi({ '/api/me': { status: 200, body: ben } })
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: /Welcome back/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Delete|Restore|Deleted|Permanently)/ })).not.toBeInTheDocument()
    expect(calls.filter((c) => c.startsWith('/api/members'))).toEqual([])
  })
})

// UC9 of issue #12: an Admin removes a deleted member for good, after being told it cannot be undone.
describe('members page: permanent delete (UC9)', () => {
  const openDeleted = async () => {
    const api = backend()
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await screen.findByRole('table', { name: 'Deleted members' })
    return { ...api, user }
  }

  it('is offered only on the Deleted list, next to Restore', async () => {
    const { user } = await openDeleted()
    expect(screen.getByRole('button', { name: 'Permanently delete Hana Kim' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Restore Hana Kim' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Active' }))
    await screen.findByRole('table', { name: 'Members' })
    expect(screen.queryByRole('button', { name: /^Permanently delete/ })).not.toBeInTheDocument()
  })

  it('asks first, in words that say it cannot be undone, and starts on Cancel; nothing is sent', async () => {
    const { user, requests } = await openDeleted()
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))

    const dialog = await screen.findByRole('dialog', { name: 'Permanently delete Hana Kim?' })
    expect(dialog).toHaveAccessibleDescription('This removes their account for good. It cannot be undone, and they cannot be restored.')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeInTheDocument()
    expect(changes(requests)).toHaveLength(0)
  })

  it.each([
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ])('%s keeps the member and sends nothing', async (_name, dismiss) => {
    const { user, requests } = await openDeleted()
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))
    await screen.findByRole('dialog')

    await dismiss(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(changes(requests)).toHaveLength(0)
    expect(within(screen.getByRole('table', { name: 'Deleted members' })).getByText('Hana Kim')).toBeInTheDocument()
  })

  it('confirming sends the permanent DELETE with the CSRF token, and the member is gone for good', async () => {
    const { user, requests } = await openDeleted()
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))

    expect(await screen.findByText(/Hana Kim was permanently deleted/)).toBeInTheDocument()
    const [sent] = changes(requests)
    expect(sent.method).toBe('DELETE')
    expect(sent.url).toBe('/api/members/8/permanent')
    expect(sent.headers['x-csrf-token']).toBe(aiko.csrfToken)
    expect(sent.body).toBeUndefined()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'No deleted members' })).toBeInTheDocument()

    // Gone from the server too: switching away and back asks again and finds nothing.
    await user.click(screen.getByRole('button', { name: 'Active' }))
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    expect(await screen.findByRole('heading', { name: 'No deleted members' })).toBeInTheDocument()
    expect(screen.queryByText('Hana Kim')).not.toBeInTheDocument()
  })

  it('confirming twice sends one request, and the dialog is busy meanwhile', async () => {
    const held = gate({ status: 204 })
    const api = backend({ 'DELETE /api/members/8/permanent': () => held.wait })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await screen.findByRole('table', { name: 'Deleted members' })
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))

    await user.dblClick(screen.getByRole('button', { name: 'Delete permanently' }))
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument() // cannot be closed while it runs
    held.open()
    expect(await screen.findByText(/Hana Kim was permanently deleted/)).toBeInTheDocument()
    expect(changes(api.requests)).toHaveLength(1)
  })

  it.each([
    [403, /don't have permission/],
    [404, /already removed, or is not deleted any more/],
    [500, /Something went wrong/],
  ])('a %i shows a plain message without a status code', async (status, text) => {
    backend({ 'DELETE /api/members/8/permanent': { status, body: { message: 'raw server text, never shown' } } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await screen.findByRole('table', { name: 'Deleted members' })
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(alert.textContent).not.toMatch(new RegExp(`\\b${status}\\b|raw server|error|fetch`, 'i'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    if (status !== 404) expect(within(screen.getByRole('table', { name: 'Deleted members' })).getByText('Hana Kim')).toBeInTheDocument() // a failure keeps the row
  })

  it('a session that ends during a permanent delete sends the person back to login', async () => {
    backend({ 'DELETE /api/members/8/permanent': { status: 401 } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await screen.findByRole('table', { name: 'Deleted members' })
    await user.click(screen.getByRole('button', { name: 'Permanently delete Hana Kim' }))
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?next=%2Fmembers$/)
  })

  it('a name containing HTML is shown as text in the confirmation', async () => {
    const hostile = { ...deletedMembers[0], displayName: '<img src=x onerror=alert(1)>' }
    backend({ '/api/members?status=deleted': { status: 200, body: [hostile] } })
    const user = userEvent.setup()
    renderApp('/members')
    await screen.findByRole('table', { name: 'Members' })
    await user.click(screen.getByRole('button', { name: 'Deleted' }))
    await user.click(await screen.findByRole('button', { name: 'Permanently delete <img src=x onerror=alert(1)>' }))
    expect(screen.getByRole('dialog', { name: 'Permanently delete <img src=x onerror=alert(1)>?' })).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })
})
