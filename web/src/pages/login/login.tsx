import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { login } from '../../api/login.ts'
import BrandMark from '../../components/BrandMark.tsx'
import BrandPanel from '../../components/BrandPanel.tsx'
import Button from '../../components/Button.tsx'
import ErrorBanner from '../../components/ErrorBanner.tsx'
import FormField from '../../components/FormField.tsx'
import PasswordField from '../../components/PasswordField.tsx'
import { safeNext } from '../../lib/safeNext.ts'

// One message for a wrong password and for an unknown email, so the page never
// reveals whether an email has an account (memo UC1).
const WRONG_CREDENTIALS = 'Email or password is incorrect.'
// Anything else that goes wrong: no status code, no technical detail.
const SIGN_IN_FAILED = "We couldn't sign you in right now. Try again in a moment."

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type FieldErrors = { email?: string; password?: string }

// Checks done in the browser before anything is sent. They save a round trip and
// help the person typing, but they are a convenience, not security: the Go API
// validates again and is the only check that counts (memo section 6).
function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  const trimmed = email.trim()
  if (!trimmed) errors.email = 'Enter your email address.'
  else if (!EMAIL_SHAPE.test(trimmed)) errors.email = 'Enter a valid email address.'
  if (!password) errors.password = 'Enter your password.'
  return errors
}

// UC1: a Member or an Admin signs in with an email and a password.
export default function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Where the cursor goes after a failed attempt. `count` changes on every failure,
  // so the effect below runs again even when the target is the same as last time.
  const [refocus, setRefocus] = useState<{ target: 'password' | 'submit'; count: number } | null>(null)

  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => {
    document.title = 'Sign in · IST Member Portal'
    // If the page goes away mid-request, drop the request instead of acting on its answer.
    return () => request.current?.abort()
  }, [])

  // Focus has to move after the render that re-enables the form: while a request is
  // running the inputs and the button are disabled, and a disabled element cannot
  // take focus. (A disabled button also drops focus, so this gives it back.)
  useEffect(() => {
    if (!refocus) return
    ;(refocus.target === 'password' ? passwordRef : submitRef).current?.focus()
  }, [refocus])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const errors = validate(email, password)
    setFieldErrors(errors)
    setFormError(null)
    if (errors.email || errors.password) {
      ;(errors.email ? emailRef : passwordRef).current?.focus()
      return
    }

    setSubmitting(true)
    request.current = new AbortController()
    const { signal } = request.current
    const result = await login({ email: email.trim(), password }, signal)
    if (signal.aborted) return

    if (result === 'signed-in') {
      // replace: the login page should not be one Back press away after signing in.
      navigate(safeNext(searchParams.get('next')), { replace: true })
      return
    }

    setSubmitting(false)
    if (result === 'wrong-credentials') {
      setFormError(WRONG_CREDENTIALS)
      // Keep the email, clear the password, and put the cursor where the retry starts.
      setPassword('')
      setRefocus((r) => ({ target: 'password', count: (r?.count ?? 0) + 1 }))
    } else {
      // Not the person's mistake, so nothing is cleared; the button is where they retry.
      setFormError(SIGN_IN_FAILED)
      setRefocus((r) => ({ target: 'submit', count: (r?.count ?? 0) + 1 }))
    }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[5fr_6fr]">
      <BrandPanel />
      <main className="flex min-h-screen items-center justify-center bg-xoo-grey-50 px-6 py-10 lg:min-h-0">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <BrandMark />
          </div>
          <section className="rounded-xl bg-white p-8 shadow-sm ring-1 ring-xoo-grey-200">
            {/* tracking-tight: Inter is spaced for body size, so headings are pulled in a little. */}
            <h1 className="text-2xl font-semibold tracking-tight text-xoo-charcoal">Sign in</h1>
            <p className="mt-1 text-sm text-xoo-grey-500">Use the account your Admin created for you.</p>

            {/* method="post": if the form is ever submitted without JavaScript, the
                browser sends the password in the request body, never in the URL. */}
            <form onSubmit={onSubmit} noValidate method="post" className="mt-6 space-y-4">
              {formError && <ErrorBanner>{formError}</ErrorBanner>}
              <FormField
                id="email"
                label="Email"
                type="email"
                value={email}
                onChange={setEmail}
                autoComplete="username"
                error={fieldErrors.email}
                disabled={submitting}
                inputRef={emailRef}
              />
              <PasswordField
                id="password"
                label="Password"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                error={fieldErrors.password}
                disabled={submitting}
                inputRef={passwordRef}
              />
              <Button type="submit" busy={submitting} ref={submitRef}>
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </section>
          <p className="mt-4 text-center text-xs text-xoo-grey-500">Accounts are created by an Admin.</p>
        </div>
      </main>
    </div>
  )
}
