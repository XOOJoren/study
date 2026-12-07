import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useMatch, useNavigate } from 'react-router'
import { deleteMember } from '../../api/deleteMember.ts'
import { getMembers, type MembersResult, type MemberStatus } from '../../api/members.ts'
import type { Member } from '../../api/types.ts'
import { permanentlyDeleteMember } from '../../api/permanentlyDeleteMember.ts'
import { restoreMember } from '../../api/restoreMember.ts'
import { useMe } from '../../auth/AuthContext.ts'
import Button from '../../components/Button.tsx'
import ConfirmDialog from '../../components/ConfirmDialog.tsx'
import EmptyState from '../../components/EmptyState.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import ErrorBanner from '../../components/ErrorBanner.tsx'
import Icon from '../../components/Icon.tsx'
import MemberTable, { type MemberRow } from '../../components/MemberTable.tsx'
import NotAllowed from '../../components/NotAllowed.tsx'
import PageHeader from '../../components/PageHeader.tsx'
import SearchField from '../../components/SearchField.tsx'
import SegmentedControl from '../../components/SegmentedControl.tsx'
import StatCard from '../../components/StatCard.tsx'
import TableSkeleton from '../../components/TableSkeleton.tsx'
import AddMemberModal from './add-member-modal.tsx'
import EditMemberModal, { MemberNotFoundModal } from './edit-member-modal.tsx'
import AttendanceSection from './attendance-section.tsx'

type State = { kind: 'loading' } | MembersResult
type Notice = { tone: 'error' | 'success'; text: string }

// Plain words for what went wrong. No status code and no server text (memo S13): the
// Go API's own message is shown only for a 400, where it names the problem.
const FAILED_TEXT = 'Something went wrong on our side. Try again in a moment.'
const FORBIDDEN_TEXT = "You don't have permission to do that."

// UC4: the member list, the Admin dashboard, with the Admin's actions on it: Edit (UC5, UC6,
// in a modal that asks before saving and says when it worked), Add user (a modal, from the button
// in the header), Delete with a confirmation (UC7) and, under
// "Deleted", Restore (UC8) and Delete permanently with a confirmation (UC9).
//
// The edit modal is part of this page and of its URL: /members/:id/edit shows this same list
// with the modal open over it, so the Edit link, the back button, a reload and a typed
// address all work, and the list behind the modal never has to load again.
//
// RequireAdmin keeps a Member from ever
// getting here, so this page never asks the API for the list on a Member's behalf; and if
// the API still answers 403, the page shows the same "Not allowed" screen (defence in
// depth: the Go API is the check that counts, memo section 6).
// The order the API gives the list: by name ignoring case, then by id.
const byName = (a: Member, b: Member) => a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase()) || a.id - b.id
// const TEMP_ROWS: AttendanceRow[] = [
//   { id: 1, displayName: 'Ben Cruz', checkInAt: '2026-12-03T09:02:00+08:00', checkOutAt: null },
//   { id: 2, displayName: 'Ana Reyes', checkInAt: '2026-12-03T08:55:00+08:00', checkOutAt: null },
// ]
export default function MembersPage() {
  const me = useMe()
  const navigate = useNavigate()
  const location = useLocation()
  // Set only on /members/:id/edit. Only digits count: "abc", "2x" and "-1" are not member ids.
  const editId = useMatch('/members/:id/edit')?.params.id
  const editing = editId !== undefined
  const editMemberId = editing && /^\d{1,15}$/.test(editId) ? Number(editId) : null
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<MemberStatus>('active')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [adding, setAdding] = useState(false) // the Add user modal is open
  const [pendingDelete, setPendingDelete] = useState<MemberRow | null>(null)
  const [pendingPermanent, setPendingPermanent] = useState<MemberRow | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const working = useRef(false) // one action at a time, even for two quick clicks
  // After a row is removed its button is gone, so focus goes to the list heading instead.
  const [focusList, setFocusList] = useState(0)
  const listHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    document.title = 'Members · IST Member Portal'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    // The Deleted list is asked for only once the Admin switches to it.
    getMembers(controller.signal, { status: view }).then((result) => {
      if (!controller.signal.aborted) setState(result)
    })
    return () => controller.abort()
  }, [attempt, view])

  useEffect(() => {
    if (focusList > 0) listHeading.current?.focus()
  }, [focusList])

  function switchView(next: MemberStatus) {
    if (next === view) return
    setState({ kind: 'loading' })
    setNotice(null)
    setView(next)
  }

  function removeFromList(id: number) {
    setState((s) => (s.kind === 'ok' ? { kind: 'ok', members: s.members.filter((m) => m.id !== id) } : s))
  }

  async function confirmDelete() {
    if (!pendingDelete || working.current) return
    const target = pendingDelete
    working.current = true
    setBusyId(target.id)
    const result = await deleteMember(target.id, me.csrfToken)
    working.current = false
    setBusyId(null)
    setPendingDelete(null)

    if (result.kind === 'unauthenticated') return setState({ kind: 'unauthenticated' })
    if (result.kind === 'ok') {
      removeFromList(target.id)
      setNotice({ tone: 'success', text: `${target.displayName} was deleted. You can restore them under Deleted.` })
      setFocusList((n) => n + 1)
    } else if (result.kind === 'notFound') {
      removeFromList(target.id)
      setNotice({ tone: 'error', text: `${target.displayName} was already deleted or no longer exists.` })
      setFocusList((n) => n + 1)
    } else if (result.kind === 'forbidden') {
      setNotice({ tone: 'error', text: `${FORBIDDEN_TEXT} ${target.displayName} was not deleted.` })
    } else if (result.kind === 'invalid') {
      setNotice({ tone: 'error', text: result.message })
    } else {
      setNotice({ tone: 'error', text: `${FAILED_TEXT} ${target.displayName} was not deleted.` })
    }
  }

  // UC9: a deleted member is removed for good, after a confirmation that says it cannot be undone.
  async function confirmPermanentDelete() {
    if (!pendingPermanent || working.current) return
    const target = pendingPermanent
    working.current = true
    setBusyId(target.id)
    const result = await permanentlyDeleteMember(target.id, me.csrfToken)
    working.current = false
    setBusyId(null)
    setPendingPermanent(null)

    if (result.kind === 'unauthenticated') return setState({ kind: 'unauthenticated' })
    if (result.kind === 'ok') {
      removeFromList(target.id)
      setNotice({ tone: 'success', text: `${target.displayName} was permanently deleted.` })
      setFocusList((n) => n + 1)
    } else if (result.kind === 'notFound') {
      removeFromList(target.id)
      setNotice({ tone: 'error', text: `${target.displayName} was already removed, or is not deleted any more.` })
      setFocusList((n) => n + 1)
    } else if (result.kind === 'forbidden') {
      setNotice({ tone: 'error', text: `${FORBIDDEN_TEXT} ${target.displayName} was not removed.` })
    } else if (result.kind === 'invalid') {
      setNotice({ tone: 'error', text: result.message })
    } else {
      setNotice({ tone: 'error', text: `${FAILED_TEXT} ${target.displayName} was not removed.` })
    }
  }

  async function restore(target: MemberRow) {
    if (working.current) return
    working.current = true
    setBusyId(target.id)
    setNotice(null)
    const result = await restoreMember(target.id, me.csrfToken)
    working.current = false
    setBusyId(null)

    if (result.kind === 'unauthenticated') return setState({ kind: 'unauthenticated' })
    if (result.kind === 'ok') {
      removeFromList(target.id)
      setNotice({ tone: 'success', text: `${target.displayName} was restored and can sign in again.` })
    } else if (result.kind === 'notFound') {
      removeFromList(target.id)
      setNotice({ tone: 'error', text: `${target.displayName} is not deleted any more, or no longer exists.` })
    } else if (result.kind === 'conflict') {
      setNotice({
        tone: 'error',
        text: `${target.displayName} can't be restored: their email is now used by an active member. Change that member's email first, then try again.`,
      })
    } else if (result.kind === 'forbidden') {
      setNotice({ tone: 'error', text: `${FORBIDDEN_TEXT} ${target.displayName} was not restored.` })
    } else if (result.kind === 'invalid') {
      setNotice({ tone: 'error', text: result.message })
    } else {
      setNotice({ tone: 'error', text: `${FAILED_TEXT} ${target.displayName} was not restored.` })
    }
    setFocusList((n) => n + 1)
  }

  const members = useMemo(() => (state.kind === 'ok' ? state.members : []), [state])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return members
    return members.filter((m) => `${m.displayName} ${m.email}`.toLowerCase().includes(q))
  }, [members, query])

  // The session ended while the page was open: back to sign-in, then back to this same address
  // (the list, or the edit modal that was open).
  if (state.kind === 'unauthenticated') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }
  if (state.kind === 'forbidden') return <NotAllowed />

  // Closing the edit modal goes back one step when it was opened from the list, so the back
  // button and Close do the same thing; a modal opened by a typed address goes to the list.
  const fromList = (location.state as { fromList?: boolean } | null)?.fromList === true
  const closeEdit = () => (fromList ? navigate(-1) : navigate('/members', { replace: true }))

  function saved(member: Member) {
    setState((s) =>
      s.kind === 'ok' ? { kind: 'ok', members: s.members.map((m) => (m.id === member.id ? member : m)).sort(byName) } : s,
    )
  }

  // A member who was just added joins the Active list in its place, without loading it again.
  function added(member: Member) {
    setNotice(null)
    if (view !== 'active') return
    setState((s) => (s.kind === 'ok' ? { kind: 'ok', members: [...s.members, member].sort(byName) } : s))
  }

  const editTarget = editMemberId === null ? undefined : members.find((m) => m.id === editMemberId)

  const admins = members.filter((m) => m.role === 'admin').length

  const deletedView = view === 'deleted'

  return (
    <>
      <PageHeader
        title="Members"
        description="Everyone with an account in the portal."
        actions={
          <Button type="button" fullWidth={false} onClick={() => setAdding(true)}>
            <Icon name="userPlus" className="h-4 w-4" />
            Add user
          </Button>
        }
      />

      <div className="mt-6">
        <SegmentedControl
          label="Show members"
          options={[
            { value: 'active', label: 'Active' },
            { value: 'deleted', label: 'Deleted' },
          ]}
          value={view}
          onChange={switchView}
        />
      </div>

      {notice && (
        <div className="mt-4 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {notice.tone === 'error' ? (
              <ErrorBanner>{notice.text}</ErrorBanner>
            ) : (
              <p role="status" className="rounded-lg bg-success-soft px-3 py-2.5 text-sm text-success ring-1 ring-success/30">
                {notice.text}
              </p>
            )}
          </div>
          {/* Beside the message, not inside it, so a screen reader announces only the message. */}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="fluid grid h-10 w-10 shrink-0 place-items-center rounded-lg text-xoo-grey-500 hover:bg-xoo-grey-100 hover:text-xoo-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      )}

      {state.kind === 'loading' && (
        <div className="mt-6">
          <TableSkeleton label={deletedView ? 'Loading deleted members' : 'Loading members'} withStats={!deletedView} />
        </div>
      )}

      {state.kind === 'failed' && (
        <div className="mt-6">
          <ErrorState
            title={deletedView ? "We couldn't load the deleted members" : "We couldn't load the members"}
            message="Something went wrong on our side. Try again in a moment."
            onRetry={() => {
              setState({ kind: 'loading' })
              setAttempt((n) => n + 1)
            }}
          />
        </div>
      )}

      {state.kind === 'ok' && (
        <>
          <h2 ref={listHeading} tabIndex={-1} className="sr-only">
            {deletedView ? 'Deleted members' : 'Active members'}
          </h2>

          {!deletedView && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <StatCard icon="users" label="Members" value={members.length} />
              <StatCard icon="shield" label="Admins" value={admins} />
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <SearchField label="Search members" placeholder="Search name or email" value={query} onChange={setQuery} />
            <p className="text-sm text-xoo-grey-500" aria-live="polite">
              Showing {visible.length} of {members.length}
            </p>
          </div>

          <div className="mt-4">
            {visible.length > 0 ? (
              <MemberTable
                members={visible}
                currentUserId={me.id}
                view={view}
                busyId={busyId}
                onDelete={setPendingDelete}
                onRestore={restore}
                onPermanentDelete={setPendingPermanent}
              />
            ) : deletedView && !query.trim() ? (
              <EmptyState
                icon="users"
                title="No deleted members"
                description="Members you delete show up here, and you can restore them."
              />
            ) : (
              <EmptyState
                icon="search"
                title="No members match"
                description={query.trim() ? `Nothing matches "${query.trim()}". Try part of a name or an email.` : 'There are no members yet.'}
              />
            )}
          </div>
           {!deletedView && ( // Attendance Check in Table
           <section className="mt-8">
              <h2 className="text-base font-semibold text-xoo-charcoal">Attendance Check In</h2>
              <div className="mt-4">
                <AttendanceSection />
              </div>
            </section>
          )}
        </>
      )}

      {/* The edit modal waits for the list (the member comes from it); a bad address needs no list. */}
      {editing && editMemberId === null && <MemberNotFoundModal onClose={closeEdit} />}
      {editing && editMemberId !== null && state.kind === 'ok' && !deletedView && (
        editTarget ? (
          <EditMemberModal
            key={editTarget.id}
            member={editTarget}
            currentUserId={me.id}
            csrfToken={me.csrfToken}
            onClose={closeEdit}
            onSaved={saved}
            onBlocked={(reason) => setState({ kind: reason })}
          />
        ) : (
          <MemberNotFoundModal onClose={closeEdit} />
        )
      )}

      {adding && (
        <AddMemberModal
          csrfToken={me.csrfToken}
          onClose={() => setAdding(false)}
          onCreated={added}
          onBlocked={(reason) => setState({ kind: reason })}
        />
      )}

      {pendingPermanent && (
        <ConfirmDialog
          title={`Permanently delete ${pendingPermanent.displayName}?`}
          message="This removes their account for good. It cannot be undone, and they cannot be restored."
          confirmLabel="Delete permanently"
          destructive
          busy={busyId === pendingPermanent.id}
          onConfirm={confirmPermanentDelete}
          onCancel={() => setPendingPermanent(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title={`Delete ${pendingDelete.displayName}?`}
          message="They will no longer be able to sign in. You can restore them later."
          confirmLabel="Delete"
          destructive
          busy={busyId === pendingDelete.id}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </>
  )
}
