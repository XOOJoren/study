import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createMember } from '../../api/createMember.ts'
import type { Member, NewMemberField, Role } from '../../api/types.ts'
import Button from '../../components/Button.tsx'
import ErrorBanner from '../../components/ErrorBanner.tsx'
import FormField from '../../components/FormField.tsx'
import Icon from '../../components/Icon.tsx'
import Modal from '../../components/Modal.tsx'
import { useModalClose } from '../../components/modalContext.ts'
import PasswordField from '../../components/PasswordField.tsx'
import SelectField from '../../components/SelectField.tsx'

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NAME_MAX = 100
const EMAIL_MAX = 254
const PASSWORD_MIN = 12
const PASSWORD_MAX = 72 // bytes: bcrypt reads no more than this

// Plain words, no status codes and no server text (memo S13).
const EMAIL_TAKEN = 'This email is already used by another member.'
const CREATE_FAILED = "We couldn't add the member right now. Try again in a moment."
const ROLE_LABEL: Record<Role, string> = { member: 'Member', admin: 'Admin' }

type FieldErrors = Partial<Record<NewMemberField, string>>

// The two steps of adding a member, inside the one modal: fill in the form, then see that it worked.
type Stage = 'form' | 'created'

const WORDS: Record<Stage, { title: string; description: string }> = {
  form: {
    title: 'Add user',
    description: 'Choose their first password (12 to 72 characters) and give it to them in person or by a private message.',
  },
  created: { title: 'User added', description: 'The account is ready.' },
}

// Checks done in the browser before anything is sent. They save a round trip, but they are a
// convenience, not security: the Go API validates again (memo section 6).
function validate(name: string, email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  const n = name.trim()
  const e = email.trim()
  if (!n) errors.displayName = 'Enter a display name.'
  else if ([...n].length > NAME_MAX) errors.displayName = `Use ${NAME_MAX} characters or fewer.`
  if (!e) errors.email = 'Enter an email address.'
  else if (!EMAIL_SHAPE.test(e) || e.length > EMAIL_MAX) errors.email = 'Enter a valid email address.'

  const bytes = new TextEncoder().encode(password).length
  if (bytes < PASSWORD_MIN) errors.password = `Use at least ${PASSWORD_MIN} characters.`
  else if (bytes > PASSWORD_MAX) errors.password = `Use no more than ${PASSWORD_MAX} characters.`
  return errors
}

// The "Add user" modal. It opens over the member list from the button in the page header. `onCreated`
// gives the new member to the page, so the list shows them without loading again. A 401 or a 403
// is not for this form to show: it tells the page (`onBlocked`), which redirects or shows "Not allowed".
export default function AddMemberModal({
  csrfToken,
  onClose,
  onCreated,
  onBlocked,
}: {
  csrfToken: string
  onClose: () => void
  onCreated: (member: Member) => void
  onBlocked: (reason: 'unauthenticated' | 'forbidden') => void
}) {
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<Stage>('form')
  const words = WORDS[stage]
  return (
    <Modal title={words.title} description={words.description} onClose={onClose} busy={busy}>
      <AddMemberForm
        csrfToken={csrfToken}
        onCreated={onCreated}
        onBlocked={onBlocked}
        onBusyChange={setBusy}
        onStageChange={setStage}
      />
    </Modal>
  )
}

function AddMemberForm({
  csrfToken,
  onCreated,
  onBlocked,
  onBusyChange,
  onStageChange,
}: {
  csrfToken: string
  onCreated: (member: Member) => void
  onBlocked: (reason: 'unauthenticated' | 'forbidden') => void
  onBusyChange: (busy: boolean) => void
  onStageChange: (stage: Stage) => void
}) {
  const closeModal = useModalClose()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [created, setCreated] = useState<Member | null>(null)
  const sending = useRef(false) // a second submit while one is running does nothing
  const request = useRef<AbortController | null>(null)

  const [refocus, setRefocus] = useState<{ target: NewMemberField | 'save'; count: number } | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const roleRef = useRef<HTMLSelectElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => onBusyChange(submitting), [submitting, onBusyChange])
  useEffect(() => {
    if (created) doneRef.current?.focus()
  }, [created])

  // Focus moves after the render that re-enables the form: a disabled field cannot take it.
  useEffect(() => {
    if (!refocus) return
    const el = { displayName: nameRef, email: emailRef, role: roleRef, password: passwordRef, save: saveRef }[refocus.target]
    el.current?.focus()
  }, [refocus])
  const focus = (target: NewMemberField | 'save') => setRefocus((r) => ({ target, count: (r?.count ?? 0) + 1 }))

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current) return

    const errors = validate(name, email, password)
    setFieldErrors(errors)
    setFormError(null)
    const first = (['displayName', 'email', 'password'] as const).find((f) => errors[f])
    if (first) {
      focus(first)
      return
    }

    sending.current = true
    setSubmitting(true)
    request.current = new AbortController()
    const { signal } = request.current
    const result = await createMember({ displayName: name.trim(), email: email.trim(), role, password }, csrfToken, signal)
    if (signal.aborted) return
    sending.current = false

    if (result.kind === 'ok') {
      setPassword('') // it is not needed any more, and should not stay in the page
      setCreated(result.member)
      setSubmitting(false)
      onStageChange('created')
      onCreated(result.member)
      return
    }
    if (result.kind === 'unauthenticated' || result.kind === 'forbidden') {
      onBlocked(result.kind)
      return
    }

    setSubmitting(false)
    if (result.kind === 'conflict') {
      setFieldErrors({ email: EMAIL_TAKEN })
      focus('email')
    } else if (result.kind === 'invalid' && result.field) {
      setFieldErrors({ [result.field]: result.message })
      focus(result.field)
    } else if (result.kind === 'invalid') {
      setFormError(result.message)
      focus('save')
    } else {
      setFormError(CREATE_FAILED)
      focus('save')
    }
  }

  if (created) {
    return (
      <div className="mt-5">
        <p role="status" className="flex items-start gap-2 rounded-lg bg-success-soft px-3 py-2.5 text-sm text-success ring-1 ring-success/30">
          <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{created.displayName} was added and can sign in now.</span>
        </p>
        <dl className="mt-4 divide-y divide-xoo-grey-100 rounded-lg ring-1 ring-xoo-grey-200">
          {[
            ['Display name', created.displayName],
            ['Email', created.email],
            ['Role', ROLE_LABEL[created.role]],
          ].map(([label, value]) => (
            <div key={label} className="px-4 py-3">
              <dt className="text-xs font-semibold tracking-wide text-xoo-grey-500 uppercase">{label}</dt>
              <dd className="mt-1 text-sm font-medium break-words text-xoo-charcoal">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex justify-end">
          <div className="sm:w-32">
            <Button type="button" ref={doneRef} onClick={() => closeModal()}>
              Done
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
      {formError && <ErrorBanner>{formError}</ErrorBanner>}
      <FormField
        id="new-displayName"
        label="Display name"
        value={name}
        onChange={setName}
        autoComplete="off"
        error={fieldErrors.displayName}
        disabled={submitting}
        inputRef={nameRef}
      />
      <FormField
        id="new-email"
        label="Email"
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="off"
        error={fieldErrors.email}
        disabled={submitting}
        inputRef={emailRef}
      />
      <SelectField
        id="new-role"
        label="Role"
        value={role}
        onChange={(v) => setRole(v === 'admin' ? 'admin' : 'member')}
        options={[
          { value: 'member', label: 'Member' },
          { value: 'admin', label: 'Admin' },
        ]}
        error={fieldErrors.role}
        disabled={submitting}
        selectRef={roleRef}
      />
      <PasswordField
        id="new-password"
        label="First password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        error={fieldErrors.password}
        disabled={submitting}
        inputRef={passwordRef}
      />
      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={() => closeModal()}
          disabled={submitting}
          className="fluid rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-xoo-charcoal ring-1 ring-xoo-grey-300 hover:bg-xoo-grey-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Cancel
        </button>
        <div className="sm:w-36">
          <Button type="submit" busy={submitting} ref={saveRef}>
            {submitting ? 'Adding…' : 'Add user'}
          </Button>
        </div>
      </div>
    </form>
  )
}
