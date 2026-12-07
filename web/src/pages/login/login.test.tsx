import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import LoginPage from './login.tsx'

// These tests cover UC1 of the design memo (issue #2), including the refused cases.
// The Go API does not have /api/login yet, so fetch is replaced by a fake that
// answers the way the memo says the API will.

const WRONG = 'Email or password is incorrect.'
const FAILED = "We couldn't sign you in right now. Try again in a moment."

// Shows the current URL, so a test can check where the page navigated to and that
// no credential ended up in the address bar.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function renderLogin(url = '/login') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Where />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/profile" element={<p>Profile screen</p>} />
        <Route path="/members" element={<p>Members screen</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

// A fake fetch that answers every call with this status.
function apiAnswers(status: number) {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status })))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

// A fake fetch that does not answer until the test says so.
function apiWaits() {
  let answer: (status: number) => void = () => {}
  const fetchMock = vi.fn(
    () => new Promise<Response>((resolve) => (answer = (status) => resolve(new Response(null, { status })))),
  )
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, answer: (status: number) => answer(status) }
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  if (email) await user.type(screen.getByLabelText('Email'), email)
  if (password) await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('login page, UC1', () => {
  it('renders the labelled fields and the Sign in button', () => {
    renderLogin()

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('rejects an empty or malformed email without sending a request', async () => {
    const fetchMock = apiAnswers(200)
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, '', 'secret-pass')
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')

    await user.type(screen.getByLabelText('Email'), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks for a password without sending a request', async () => {
    const fetchMock = apiAnswers(200)
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, 'aiko.tanaka@example.com', '')

    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveFocus()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends POST /api/login with the JSON body and goes to /profile on 200', async () => {
    const fetchMock = apiAnswers(200)
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, '  aiko.tanaka@example.com ', 'secret-pass')

    await waitFor(() => expect(screen.getByText('Profile screen')).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/login')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    // The email is trimmed; the password is sent exactly as typed.
    expect(JSON.parse(init.body as string)).toEqual({ email: 'aiko.tanaka@example.com', password: 'secret-pass' })
  })

  it('shows the same generic message for a 401 whatever the email', async () => {
    apiAnswers(401)
    const user = userEvent.setup()
    const { unmount } = renderLogin()

    // An email that could have an account, then one that surely does not.
    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'wrong-pass')
    const first = (await screen.findByRole('alert')).textContent
    unmount()

    renderLogin()
    await fillAndSubmit(user, 'nobody@example.com', 'wrong-pass')
    const second = (await screen.findByRole('alert')).textContent

    expect(first).toBe(WRONG)
    expect(second).toBe(first)
    // The message must not say which half was wrong, or repeat what was typed.
    expect(second).not.toMatch(/nobody|aiko|unknown|exist|account/i)
  })

  it.each([
    ['a 500', () => apiAnswers(500)],
    ['a 404 because the endpoint does not exist yet', () => apiAnswers(404)],
    ['a network error', () => vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))],
  ])('shows a different generic message for %s', async (_name, arrange) => {
    arrange()
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'secret-pass')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(FAILED)
    expect(alert).not.toHaveTextContent(WRONG)
    // No status code or error text leaks into the page.
    expect(alert.textContent).not.toMatch(/500|404|TypeError|fetch/i)
    // Nothing the person typed is lost, and focus is back on the button to retry.
    expect(screen.getByLabelText('Email')).toHaveValue('aiko.tanaka@example.com')
    expect(screen.getByLabelText('Password')).toHaveValue('secret-pass')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus()
  })

  it('disables the button while the request is running and sends it only once', async () => {
    const { fetchMock, answer } = apiWaits()
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'secret-pass')

    const busy = screen.getByRole('button', { name: 'Signing in…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')
    await user.click(busy)
    await user.keyboard('{Enter}')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    answer(401)
    expect(await screen.findByRole('alert')).toHaveTextContent(WRONG)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('clears the password, keeps the email and focuses the password after a 401', async () => {
    apiAnswers(401)
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'wrong-pass')

    await screen.findByRole('alert')
    expect(screen.getByLabelText('Email')).toHaveValue('aiko.tanaka@example.com')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveFocus()
  })

  it('never puts the email or the password in the URL', async () => {
    apiAnswers(401)
    const user = userEvent.setup()
    renderLogin()

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'secret-pass')
    await screen.findByRole('alert')

    // Memo Appendix A, URL rule 2 and test U10.
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login$/)
    expect(document.querySelector('form')).toHaveAttribute('method', 'post')
  })

  it('shows and hides the password with a button that says what it does', async () => {
    const user = userEvent.setup()
    renderLogin()
    const field = screen.getByLabelText('Password')

    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(field).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(field).toHaveAttribute('type', 'password')
  })

  it('goes to the next screen after sign-in when next is a known screen', async () => {
    apiAnswers(200)
    const user = userEvent.setup()
    renderLogin('/login?next=/members')

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'secret-pass')

    await waitFor(() => expect(screen.getByText('Members screen')).toBeInTheDocument())
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/members$/)
  })

  it('ignores a next that points to another site (open redirect)', async () => {
    apiAnswers(200)
    const user = userEvent.setup()
    renderLogin('/login?next=https://evil.example')

    await fillAndSubmit(user, 'aiko.tanaka@example.com', 'secret-pass')

    await waitFor(() => expect(screen.getByText('Profile screen')).toBeInTheDocument())
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/profile$/)
  })
})
