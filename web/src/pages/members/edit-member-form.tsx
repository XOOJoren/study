import { useEffect, useRef, useState, type FormEvent } from 'react'
import { updateMember } from '../../api/updateMember.ts'
import type { Member, MemberChanges, MemberField, Role } from '../../api/types.ts'
import Avatar from '../../components/Avatar.tsx'
import Button from '../../components/Button.tsx'
import ErrorBanner from '../../components/ErrorBanner.tsx'
import FormField from '../../components/FormField.tsx'
import Icon from '../../components/Icon.tsx'
import { useModalClose } from '../../components/modalContext.ts'
import SelectField from '../../components/SelectField.tsx'

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NAME_MAX = 100
const EMAIL_MAX = 254

// Plain words, no status codes and no server text (memo S13).
const EMAIL_TAKEN = 'This email is already used by another member.'
const NOT_FOUND = 'This member no longer exists, or was deleted. Go back to the list to see who is there.'
const SAVE_FAILED = "We couldn't save the changes right now. Try again in a moment."
const OWN_ROLE = "You can't change your own role"

type FieldErrors = Partial<Record<MemberField, string>>

// The three steps of an edit, all inside the one modal: change the fields, review what will
// change and confirm, then see that it was saved.
export type EditStage = 'edit' | 'review' | 'saved'

// One line of the review: what a field was and what it will be.
type Change = { label: string; from: string; to: string }
const ROLE_LABEL: Record<Role, string> = { member: 'Member', admin: 'Admin' }

function describeChanges(member: Member, changes: MemberChanges): Change[] {
  const list: Change[] = []
  if (changes.displayName !== undefined) list.push({ label: 'Display name', from: member.displayName, to: changes.displayName })
  if (changes.email !== undefined) list.push({ label: 'Email', from: member.email, to: changes.email })
  if (changes.role !== undefined) list.push({ label: 'Role', from: ROLE_LABEL[member.role], to: ROLE_LABEL[changes.role] })
  return list
}

function ChangeList({ changes }: { changes: Change[] }) {
  return (
    <dl className="mt-4 divide-y divide-xoo-grey-100 rounded-lg ring-1 ring-xoo-grey-200">
      {changes.map((c) => (
        <div key={c.label} className="px-4 py-3">
          <dt className="text-xs font-semibold tracking-wide text-xoo-grey-500 uppercase">{c.label}</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
            <span className="text-xoo-grey-500 line-through">{c.from}</span>
            <Icon name="arrowRight" className="h-4 w-4 shrink-0 text-xoo-grey-400" />
            <span className="font-medium text-xoo-charcoal">{c.to}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

// Checks done in the browser before anything is sent. They save a round trip, but they
// are a convenience, not security: the Go API validates again (memo section 6).
function validate(name: string, email: string): FieldErrors {
  const errors: FieldErrors = {}
  const n = name.trim()
  const e = email.trim()
  if (!n) errors.displayName = 'Enter a display name.'
  else if ([...n].length > NAME_MAX) errors.displayName = `Use ${NAME_MAX} characters or fewer.`
  if (!e) errors.email = 'Enter an email address.'
  else if (!EMAIL_SHAPE.test(e) || e.length > EMAIL_MAX) errors.email = 'Enter a valid email address.'
  return errors
}

// UC5 and UC6: the form, inside the edit modal, that edits one member, in three steps. Save
// does not send anything: it opens a review that lists each change as before and after, and
// only "Save changes" there sends the request. It sends only what changed, with the CSRF
// token from GET /api/me. When the API answers 200 the updated member goes to the page
// (`onSaved`) and the modal says it worked; "Done" closes it. A refusal that belongs to a field
// goes back to the form with the message. A 401 or a 403 is not for this form to show: it tells
// the page (`onBlocked`), which redirects or shows "Not allowed". `onBusyChange` tells the modal
// a request is running, so Escape and the Close button wait for it, and `onStageChange` tells it
// which step to title.
export default function EditMemberForm({
  member,
  currentUserId,
  csrfToken,
  onSaved,
  onBlocked,
  onBusyChange,
  onStageChange,
}: {
  member: Member
  currentUserId: number
  csrfToken: string
  onSaved: (member: Member) => void
  onBlocked: (reason: 'unauthenticated' | 'forbidden') => void
  onBusyChange: (busy: boolean) => void
  onStageChange: (stage: EditStage) => void
}) {
  const closeModal = useModalClose()
  const isSelf = member.id === currentUserId // rule R1: an Admin cannot change their own role

  const [name, setName] = useState(member.displayName)
  const [email, setEmail] = useState(member.email)
  const [role, setRole] = useState<Role>(member.role)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [stage, setStage] = useState<EditStage>('edit')
  const [saved, setSaved] = useState<{ changes: Change[] } | null>(null)
  const sending = useRef(false) // a second submit while one is running does nothing
  const request = useRef<AbortController | null>(null)

  // Where the cursor goes after a refused save. `count` changes every time, so the
  // effect runs again even when the target is the same as last time.
  const [refocus, setRefocus] = useState<{ target: MemberField | 'save'; count: number } | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const roleRef = useRef<HTMLSelectElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => onBusyChange(submitting), [submitting, onBusyChange])

  const goTo = (next: EditStage) => {
    setStage(next)
    onStageChange(next)
  }

  // The modal only focuses its first control when it opens, so each later step puts the
  // cursor on its own safe button: Back in the review (a confirmation starts on the cautious
  // choice), Done once it is saved.
  useEffect(() => {
    if (stage === 'review') backRef.current?.focus()
    if (stage === 'saved') doneRef.current?.focus()
  }, [stage])

  // Focus moves after the render that re-enables the form: a disabled field cannot take it.
  useEffect(() => {
    if (!refocus) return
    const el = { displayName: nameRef, email: emailRef, role: roleRef, save: saveRef }[refocus.target]
    el.current?.focus()
  }, [refocus])

  const focus = (target: MemberField | 'save') => setRefocus((r) => ({ target, count: (r?.count ?? 0) + 1 }))

  // Only what differs from the member as the list showed it. The role of the Admin's own
  // row is never sent: the control is locked and the server would refuse it anyway.
  const changes: MemberChanges = {}
  if (name.trim() !== member.displayName) changes.displayName = name.trim()
  if (email.trim() !== member.email) changes.email = email.trim()
  if (!isSelf && role !== member.role) changes.role = role
  const changed = Object.keys(changes).length > 0

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current || !changed) return

    const errors = validate(name, email)
    setFieldErrors(errors)
    setFormError(null)
    if (errors.displayName || errors.email) {
      focus(errors.displayName ? 'displayName' : 'email')
      return
    }

    goTo('review')
  }

  async function save() {
    if (sending.current || !changed) return
    sending.current = true
    setSubmitting(true)
    request.current = new AbortController()
    const { signal } = request.current
    const result = await updateMember(member.id, changes, csrfToken, signal)
    if (signal.aborted) return
    sending.current = false

    if (result.kind === 'ok') {
      setSaved({ changes: describeChanges(member, changes) }) // before onSaved: `member` is the old one until then
      setSubmitting(false)
      goTo('saved')
      onSaved(result.member)
      return
    }
    if (result.kind === 'unauthenticated' || result.kind === 'forbidden') {
      onBlocked(result.kind)
      return
    }

    setSubmitting(false)
    goTo('edit') // back to the form, where the message belongs
    if (result.kind === 'conflict') {
      setFieldErrors({ email: EMAIL_TAKEN })
      focus('email')
    } else if (result.kind === 'invalid' && result.field) {
      setFieldErrors({ [result.field]: result.message })
      focus(result.field)
    } else if (result.kind === 'invalid') {
      setFormError(result.message)
      focus('save')
    } else if (result.kind === 'notFound') {
      setFormError(NOT_FOUND)
      focus('save')
    } else {
      setFormError(SAVE_FAILED)
      focus('save')
    }
  }

  return (
    <div className="mt-5">
      <div className="flex items-center gap-4 rounded-lg bg-xoo-grey-50 p-3">
        <Avatar name={member.displayName} size="lg" />
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-xoo-charcoal">{member.displayName}</h3>
          <p className="truncate text-sm text-xoo-grey-500">{member.email}</p>
        </div>
      </div>

      {stage === 'edit' && (
        <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
          {formError && <ErrorBanner>{formError}</ErrorBanner>}
          <FormField
            id="displayName"
            label="Display name"
            value={name}
            onChange={setName}
            autoComplete="off"
            error={fieldErrors.displayName}
            disabled={submitting}
            inputRef={nameRef}
          />
          <FormField
            id="email"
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
            id="role"
            label="Role"
            value={role}
            onChange={(v) => setRole(v === 'admin' ? 'admin' : 'member')}
            options={[
              { value: 'member', label: 'Member' },
              { value: 'admin', label: 'Admin' },
            ]}
            error={fieldErrors.role}
            hint={isSelf ? OWN_ROLE : undefined}
            disabled={submitting || isSelf}
            selectRef={roleRef}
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
              <Button type="submit" busy={submitting} disabled={!changed} ref={saveRef}>
                {submitting ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </form>
      )}

      {stage === 'review' && (
        <div className="mt-5">
          {formError && <ErrorBanner>{formError}</ErrorBanner>}
          <ChangeList changes={describeChanges(member, changes)} />
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              ref={backRef}
              onClick={() => {
                goTo('edit')
                focus('save')
              }}
              disabled={submitting}
              className="fluid rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-xoo-charcoal ring-1 ring-xoo-grey-300 hover:bg-xoo-grey-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Back
            </button>
            <div className="sm:w-44">
              <Button type="button" busy={submitting} onClick={save}>
                {submitting ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {stage === 'saved' && saved && (
        <div className="mt-5">
          <p role="status" className="flex items-start gap-2 rounded-lg bg-success-soft px-3 py-2.5 text-sm text-success ring-1 ring-success/30">
            <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{member.displayName} was updated successfully.</span>
          </p>
          <ChangeList changes={saved.changes} />
          <div className="mt-6 flex justify-end">
            <div className="sm:w-32">
              <Button type="button" ref={doneRef} onClick={() => closeModal()}>
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
