import { Link } from 'react-router'
import { formatDay } from '../lib/format.ts'
import Avatar from './Avatar.tsx'
import Card from './Card.tsx'
import Icon from './Icon.tsx'
import RoleBadge, { type RoleName } from './RoleBadge.tsx'

export type MemberRow = {
  id: number
  displayName: string
  email: string
  role: RoleName
  updatedAt: string
  deletedAt?: string | null
}

// The row actions share one look: an icon that nudges up on hover and the word beside it.
// `group/action` lets the icon react to the hover on the whole button.
// py-2 (and a 40px minimum on a phone) keeps the buttons easy to hit with a thumb. On a phone
// they are icon-only (the word stays for screen readers) so the name column keeps its room. The hover
// colours are split by tone so a Delete warms to red instead of grey.
const ACTION =
  'fluid group/action inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold ring-1 max-sm:px-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent max-sm:min-h-10'
const ACTION_NEUTRAL =
  'text-brand-600 ring-xoo-grey-300 hover:bg-xoo-grey-50 hover:ring-xoo-grey-500/60 focus-visible:outline-brand-600'
const ACTION_DANGER =
  'text-danger ring-danger/30 hover:bg-danger-soft hover:ring-danger/60 focus-visible:outline-danger'
const ACTION_ICON = 'h-4 w-4 transition-transform duration-200 ease-fluid motion-safe:group-hover/action:scale-110'

// The member list as a table: avatar and name, email, role chip, last update. Every
// value is placed in the page as text by React, never as HTML, so a name such as
// <img src=x onerror=alert(1)> is shown literally and nothing runs (memo S7).
//
// `view` adds an Actions column for the Admin screen: an active member gets Edit (UC5)
// and Delete (UC7), a deleted member gets Restore (UC8) and Delete permanently (UC9). Without `view` the table only
// shows the list. The Admin's own row has Delete switched off, with the reason in words
// (rule R5). That is a hint; the Go API refuses the same request on its own.
export default function MemberTable({
  members,
  currentUserId,
  view,
  onDelete,
  onRestore,
  onPermanentDelete,
  busyId = null,
}: {
  members: MemberRow[]
  currentUserId: number
  view?: 'active' | 'deleted'
  onDelete?: (member: MemberRow) => void
  onRestore?: (member: MemberRow) => void
  onPermanentDelete?: (member: MemberRow) => void
  // The member whose action is running: its buttons are off, so there is no second request.
  busyId?: number | null
}) {
  const deletedView = view === 'deleted'
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">{deletedView ? 'Deleted members' : 'Members'}</caption>
          <thead className="bg-xoo-grey-50 text-xs font-semibold tracking-wide text-xoo-grey-500 uppercase">
            <tr>
              <th scope="col" className="px-5 py-3">
                Member
              </th>
              <th scope="col" className="px-5 py-3">
                Email
              </th>
              <th scope="col" className="px-5 py-3">
                Role
              </th>
              <th scope="col" className="px-5 py-3">
                {deletedView ? 'Deleted' : 'Last updated'}
              </th>
              {view && (
                <th scope="col" className="sticky right-0 bg-xoo-grey-50 px-5 py-3 text-right">
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-xoo-grey-100">
            {members.map((m) => {
              const isSelf = m.id === currentUserId
              const reasonId = `delete-reason-${m.id}`
              return (
                <tr key={m.id} className="group hover:bg-xoo-grey-50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={m.displayName} size="sm" />
                      <span className="font-medium text-xoo-charcoal">
                        {m.displayName}
                        {isSelf && <span className="ml-1.5 text-xs font-normal text-xoo-grey-500">(you)</span>}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xoo-grey-500">
                    <span className="block max-w-56 truncate" title={m.email}>
                      {m.email}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <RoleBadge role={m.role} />
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap text-xoo-grey-500 tabular-nums">
                    {formatDay(deletedView && m.deletedAt ? m.deletedAt : m.updatedAt)}
                  </td>
                  {view && (
                    <td className="sticky right-0 bg-white px-5 py-3 group-hover:bg-xoo-grey-50">
                      <div className="flex flex-col items-end gap-1">
                        <div className="flex items-center gap-2">
                          {view === 'active' && (
                            <>
                              <Link
                                to={`/members/${m.id}/edit`}
                                state={{ fromList: true }}
                                aria-label={`Edit ${m.displayName}`}
                                className={`${ACTION} ${ACTION_NEUTRAL}`}
                              >
                                <Icon name="edit" className={ACTION_ICON} />
                                <span className="max-sm:sr-only">Edit</span>
                              </Link>
                              <button
                                type="button"
                                aria-label={`Delete ${m.displayName}`}
                                aria-describedby={isSelf ? reasonId : undefined}
                                disabled={isSelf || busyId === m.id}
                                onClick={() => onDelete?.(m)}
                                className={`${ACTION} ${ACTION_DANGER}`}
                              >
                                <Icon name="delete" className={ACTION_ICON} />
                                <span className="max-sm:sr-only">Delete</span>
                              </button>
                            </>
                          )}
                          {view === 'deleted' && (
                            <button
                              type="button"
                              aria-label={`Restore ${m.displayName}`}
                              disabled={busyId === m.id}
                              aria-busy={busyId === m.id || undefined}
                              onClick={() => onRestore?.(m)}
                              className={`${ACTION} ${ACTION_NEUTRAL}`}
                            >
                              <Icon name={busyId === m.id ? 'spinner' : 'restore'} className={busyId === m.id ? 'h-4 w-4 animate-spin' : ACTION_ICON} />
                              <span className="max-sm:sr-only">Restore</span>
                            </button>
                          )}
                          {view === 'deleted' && (
                            <button
                              type="button"
                              aria-label={`Permanently delete ${m.displayName}`}
                              disabled={busyId === m.id}
                              onClick={() => onPermanentDelete?.(m)}
                              className={`${ACTION} ${ACTION_DANGER}`}
                            >
                              <Icon name="delete" className={ACTION_ICON} />
                              <span className="max-sm:sr-only">Delete permanently</span>
                            </button>
                          )}
                        </div>
                        {view === 'active' && isSelf && (
                          <span id={reasonId} className="text-xs text-xoo-grey-500">
                            You can't delete your own account
                          </span>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
