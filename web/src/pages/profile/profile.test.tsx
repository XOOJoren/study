import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { formatClock, formatDay } from '../../lib/format.ts'
import { fakeApi, gate } from '../../test/fakeApi.ts'
import { aiko, ben } from '../../test/fixtures.ts'
import { renderApp } from '../../test/renderApp.tsx'

// UC3 of the design memo: the signed-in user's own profile, the landing page after sign-in
// for both roles. The whole app is rendered, so the routes and the guards are part of it.
describe('profile page: the Member dashboard (UC3)', () => {
  it('a Member sees the profile and no Members item in the menu', async () => {
    fakeApi({ '/api/me': { status: 200, body: ben } })
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: 'Welcome back, Ben' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: /members/i })).not.toBeInTheDocument()
    expect(within(nav).queryByText('Administration')).not.toBeInTheDocument()
    // The screen says plainly what a Member cannot do, instead of hiding it.
    expect(screen.getByText('View the member list (Admins only)')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /open the member list/i })).not.toBeInTheDocument()
    expect(screen.getAllByText('ben.reyes@example.com').length).toBeGreaterThan(0)
  })

  it('an Admin sees Profile and Members in the menu and a way to the list', async () => {
    fakeApi({ '/api/me': { status: 200, body: aiko } })
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: 'Welcome back, Aiko' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /^Members/ })).toHaveAttribute('href', '/members')
    expect(within(nav).getByText('Administration')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open the member list/i })).toHaveAttribute('href', '/members')
  })

  it('shows when the session ends and since when the person is a member', async () => {
    fakeApi({ '/api/me': { status: 200, body: ben } })
    renderApp('/profile')

    await screen.findByRole('heading', { name: 'Welcome back, Ben' })
    expect(screen.getByText('Session ends').nextElementSibling).toHaveTextContent(formatClock(ben.sessionExpiresAt))
    expect(screen.getByText('Member since').nextElementSibling).toHaveTextContent(formatDay(ben.createdAt))
    expect(screen.getByText('Your role').nextElementSibling).toHaveTextContent('Member')
  })

  it('the Admin profile does not ask for the member list', async () => {
    const { calls } = fakeApi({ '/api/me': { status: 200, body: aiko } })
    renderApp('/profile')

    await screen.findByRole('heading', { name: 'Welcome back, Aiko' })
    expect(calls).toEqual(['/api/me'])
  })

  it('opening the site root goes to the profile', async () => {
    fakeApi({ '/api/me': { status: 200, body: ben } })
    renderApp('/')

    await screen.findByRole('heading', { name: 'Welcome back, Ben' })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/profile$/)
  })

  it('shows a loading state while it asks who is signed in', async () => {
    const held = gate({ status: 200, body: ben })
    fakeApi({ '/api/me': () => held.wait })
    renderApp('/profile')

    expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
    held.open()
    expect(await screen.findByRole('heading', { name: 'Welcome back, Ben' })).toBeInTheDocument()
  })
})

describe('profile page: refused cases (UC3)', () => {
  it('a 401 from /api/me goes to login with the screen it wanted as next', async () => {
    fakeApi({ '/api/me': { status: 401 } })
    renderApp('/profile')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?next=%2Fprofile$/)
  })

  it('a failure of /api/me shows a plain message, and Try again recovers', async () => {
    let answers = 0
    fakeApi({ '/api/me': () => (answers++ === 0 ? { status: 500 } : { status: 200, body: ben }) })
    const user = userEvent.setup()
    renderApp('/profile')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("We couldn't load your account")
    expect(alert.textContent).not.toMatch(/500|error|fetch/i)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back, Ben' })).toBeInTheDocument()
  })

  it('a reply that is not a user is treated as a failure, never as a half-filled user', async () => {
    fakeApi({ '/api/me': { status: 200, body: { id: 2, role: 'owner' } } })
    renderApp('/profile')

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your account"))
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })
})
