import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { getMe } from '../api/me.ts'
import type { Me } from '../api/types.ts'
import ErrorState from '../components/ErrorState.tsx'
import { AuthContext } from './AuthContext.ts'

type State = { status: 'loading' } | { status: 'ok'; me: Me } | { status: 'unauthenticated' } | { status: 'failed' }

// Guards every screen that needs a signed-in user. It asks GET /api/me who is signed in:
//   - a 401 sends the person to the login screen, with the screen they wanted as `next`,
//     so signing in brings them back (memo URL tests U1 and U2);
//   - any other failure shows a plain message and a retry button;
//   - otherwise the screen is shown, with the user available through useMe().
// This is a convenience. The Go API checks the session on every request itself, so
// removing this guard would not let anyone read anything they should not.
export default function RequireAuth() {
  const location = useLocation()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getMe(controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (result.kind === 'ok') setState({ status: 'ok', me: result.me })
      else setState({ status: result.kind })
    })
    return () => controller.abort()
  }, [attempt])

  if (state.status === 'unauthenticated') {
    // Only the path is kept: `next` must be a plain known screen URL (see lib/safeNext).
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }

  if (state.status === 'failed') {
    return (
      <main className="grid min-h-screen place-items-center bg-xoo-grey-50 p-6">
        <div className="w-full max-w-md">
          <ErrorState
            as="h1"
            title="We couldn't load your account"
            message="Something went wrong on our side. Try again in a moment."
            onRetry={() => {
              setState({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
          />
        </div>
      </main>
    )
  }

  if (state.status === 'loading') {
    return (
      <div role="status" className="grid min-h-screen place-items-center bg-xoo-grey-50">
        <span className="sr-only">Checking your session</span>
        <span
          className="h-8 w-8 animate-spin rounded-full border-4 border-xoo-grey-200 border-t-brand-600"
          aria-hidden="true"
        />
      </div>
    )
  }

  return (
    <AuthContext.Provider value={state.me}>
      <Outlet />
    </AuthContext.Provider>
  )
}
