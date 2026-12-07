import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { fakeApi, gate } from '../test/fakeApi.ts'
import { aiko, ben, members } from '../test/fixtures.ts'
import { renderApp } from '../test/renderApp.tsx'
import clientSource from '../api/logout.ts?raw'
import buttonSource from './SignOutButton.tsx?raw'

// Opens the "Sign out?" dialog from the top bar button and confirms it.
async function signOut(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Sign out' }))
  await user.click(within(await screen.findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign out' }))
}

// UC2 (and S5): the Sign out action in the top bar of every signed-in screen. The whole app is
// rendered, so the route guards and the login screen are part of it.
describe('Sign out (UC2)', () => {
  it('is in the top bar for a Member and for an Admin', async () => {
    fakeApi({ '/api/me': { status: 200, body: ben } })
    const { unmount } = renderApp('/profile')
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    unmount()

    fakeApi({ '/api/me': { status: 200, body: aiko }, '/api/members': { status: 200, body: members } })
    renderApp('/members')
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('posts to /api/logout with the CSRF token and returns to the login screen', async () => {
    const user = userEvent.setup()
    const { requests } = fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': { status: 204 } })
    renderApp('/profile')

    await signOut(user)

    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/login')
    const sent = requests.find((r) => r.url === '/api/logout')
    expect(sent?.method).toBe('POST')
    expect(sent?.headers['x-csrf-token']).toBe('csrf-ben') // this person's token, not anyone else's
    expect(sent?.body).toBeUndefined()
  })

  it('an Admin sends the Admin session token', async () => {
    const user = userEvent.setup()
    const { requests } = fakeApi({
      '/api/me': { status: 200, body: aiko },
      '/api/members': { status: 200, body: members },
      'POST /api/logout': { status: 204 },
    })
    renderApp('/members')
    await signOut(user)
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login'))
    expect(requests.find((r) => r.url === '/api/logout')?.headers['x-csrf-token']).toBe('csrf-aiko')
  })

  it('goes to the login screen when the session was already gone (401)', async () => {
    const user = userEvent.setup()
    fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': { status: 401, body: { message: 'You are not signed in.' } } })
    renderApp('/profile')
    await signOut(user)
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login'))
  })

  it.each([
    ['a 403 (the token was refused)', { status: 403, body: { message: 'You are not allowed to do that.' } }],
    ['a 500', { status: 500, body: { message: 'Something went wrong. Try again in a moment.' } }],
  ])('stays signed in and says so after %s', async (_name, reply) => {
    const user = userEvent.setup()
    fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': reply })
    renderApp('/profile')
    await signOut(user)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("couldn't sign you out")
    expect(alert).toHaveTextContent('still signed in')
    expect(alert).not.toHaveTextContent(/403|500|csrf|token/i) // no status code or technical detail
    expect(screen.getByTestId('where')).toHaveTextContent('/profile')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument() // the dialog closed
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled() // so the person can try again
  })

  it('stays signed in after a network error, and a second try can succeed', async () => {
    const user = userEvent.setup()
    let attempt = 0
    fakeApi({
      '/api/me': { status: 200, body: ben },
      'POST /api/logout': () => (++attempt === 1 ? { status: 503 } : { status: 204 }),
    })
    renderApp('/profile')
    await signOut(user)
    await screen.findByRole('alert')

    await signOut(user)
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('the dialog is busy while the request runs, so a second click sends nothing', async () => {
    const user = userEvent.setup()
    const held = gate({ status: 204 })
    const { requests } = fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': () => held.wait })
    renderApp('/profile')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    const confirm = within(await screen.findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: /sign out|working/i })

    await user.dblClick(confirm)
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    expect(requests.filter((r) => r.url === '/api/logout')).toHaveLength(1)
    await user.keyboard('{Escape}') // cannot be closed while the request runs
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    held.open()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login'))
  })

  it('asks first: the button only opens a dialog and sends nothing', async () => {
    const user = userEvent.setup()
    const { requests } = fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': { status: 204 } })
    renderApp('/profile')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    const dialog = await screen.findByRole('dialog', { name: 'Sign out?' })
    expect(dialog).toHaveTextContent('You will need to sign in again')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus() // the safe choice
    expect(requests.some((r) => r.url === '/api/logout')).toBe(false)
    expect(screen.getByTestId('where')).toHaveTextContent('/profile')
  })

  it.each([
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ])('%s keeps the person signed in and sends nothing', async (_name, dismiss) => {
    const user = userEvent.setup()
    const { requests } = fakeApi({ '/api/me': { status: 200, body: ben }, 'POST /api/logout': { status: 204 } })
    renderApp('/profile')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    await screen.findByRole('dialog', { name: 'Sign out?' })

    await dismiss(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(requests.some((r) => r.url === '/api/logout')).toBe(false)
    expect(screen.getByTestId('where')).toHaveTextContent('/profile')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
  })

  // The session lives in an HttpOnly cookie that scripts cannot read, and the CSRF token lives in
  // memory only (memo section 7). Sign out must not copy either one into the page's own storage.
  it('the sign-out code never touches browser storage or cookies', () => {
    for (const source of [buttonSource, clientSource]) {
      expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
    }
  })
})
