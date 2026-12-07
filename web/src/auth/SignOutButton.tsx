import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { logout } from '../api/logout.ts'
import { buttonClasses } from '../components/buttonStyles.ts'
import ConfirmDialog from '../components/ConfirmDialog.tsx'
import Icon from '../components/Icon.tsx'
import { useMe } from './AuthContext.ts'

const SIGN_OUT_FAILED = "We couldn't sign you out. You are still signed in. Try again."

// UC2: asks "Sign out?" in a dialog, then ends the session on the server and goes to the login
// screen. Cancel (or Escape) leaves the person signed in with nothing sent. The token that proves the
// request comes from this page (S5) is the one GET /api/me gave, kept in the context.
// A 401 means the session was already gone, so the person is where they wanted to be: it goes to
// the login screen the same way. Any other answer keeps them here, with a message, because the
// session may still be alive and saying "signed out" would be untrue.
export default function SignOutButton() {
  const me = useMe()
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function signOut() {
    setBusy(true)
    setError(null)
    request.current = new AbortController()
    const result = await logout(me.csrfToken, request.current.signal)
    if (request.current.signal.aborted) return
    if (result.kind === 'ok' || result.kind === 'unauthenticated') {
      navigate('/login', { replace: true })
      return
    }
    // The dialog closes and the message shows in the top bar, next to the button to try again.
    setBusy(false)
    setAsking(false)
    setError(SIGN_OUT_FAILED)
  }

  return (
    <div className="flex items-center gap-2">
      {error && (
        <p role="alert" className="flex max-w-48 items-start gap-1 text-xs leading-tight text-danger">
          <Icon name="alert" className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setError(null)
          setAsking(true)
        }}
        aria-haspopup="dialog"
        className={buttonClasses('secondary')}
      >
        <Icon name="logout" className="h-4 w-4" />
        {/* On a narrow top bar only the icon shows; the words stay for screen readers. */}
        <span className="sr-only sm:not-sr-only">Sign out</span>
      </button>
      {asking && (
        <ConfirmDialog
          title="Sign out?"
          message="You will need to sign in again to use the portal."
          confirmLabel="Sign out"
          busy={busy}
          onConfirm={signOut}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  )
}
