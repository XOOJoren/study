import { useEffect, useState } from 'react'
import { checkIn } from '../../api/checkIn.ts'
import CheckButton from '../../components/CheckButton.tsx'
import { Link } from 'react-router'
import { useMe } from '../../auth/AuthContext.ts'
import Avatar from '../../components/Avatar.tsx'
import Card from '../../components/Card.tsx'
import Icon from '../../components/Icon.tsx'
import PageHeader from '../../components/PageHeader.tsx'
import RoleBadge from '../../components/RoleBadge.tsx'
import StatCard from '../../components/StatCard.tsx'
import { formatClock, formatDay } from '../../lib/format.ts'


// UC3: the signed-in user's own profile. It is the landing page after sign-in for both
// roles, so it is the Member dashboard, and for an Admin the way into the Admin screens.
export default function ProfilePage() {
  const me = useMe()
  const isAdmin = me.role === 'admin'
  const firstName = me.displayName.trim().split(/\s+/)[0] || me.displayName
  const [checking, setChecking] = useState(false) // true while the request runs
  const [checkedInAt, setCheckedInAt] = useState<string | null>(null) // set after a successful check-in
  const [checkInError, setCheckInError] = useState<string | null>(null)
  useEffect(() => {
    document.title = 'Profile · IST Member Portal'
  }, [])
  

  async function handleCheckIn() {
    setChecking(true)
    setCheckInError(null)
    const result = await checkIn(me.csrfToken)
    setChecking(false)
    if (result.kind === 'ok') setCheckedInAt(result.checkInAt)
    else if (result.kind === 'unauthenticated') setCheckInError('Your session has ended. Sign in again.')
    else if (result.kind === 'forbidden') setCheckInError('You are not allowed to do that.')
    else setCheckInError('Something went wrong. Try again in a moment.')
  }
  useEffect(() => {
    document.title = 'Profile · IST Member Portal'
  }, [])

  return (
    <>
      <PageHeader title={`Welcome back, ${firstName}`} description="Here is your account and your current session." />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard icon="shield" label="Your role" value={isAdmin ? 'Admin' : 'Member'} />
        <StatCard icon="calendar" label="Member since" value={formatDay(me.createdAt)} />
        <StatCard
          icon="clock"
          label="Session ends"
          value={formatClock(me.sessionExpiresAt)}
          hint="Sessions last 9 hours from sign-in"
        />
      </div>
      <Card className="mt-6 p-6">
  <div className="flex flex-wrap items-center justify-between gap-4">
    <div>
      <h2 className="text-base font-semibold text-xoo-charcoal">Attendance</h2>
      {checkedInAt && (
        <p className="mt-1 text-sm text-xoo-grey-500">Checked in at {formatClock(checkedInAt)}</p>
      )}
      {checkInError && (
        <p role="alert" className="mt-1 text-sm text-danger">{checkInError}</p>
      )}
    </div>
    <CheckButton onCheckIn={handleCheckIn} busy={checking} checkedIn={checkedInAt !== null} />
  </div>
</Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center gap-4">
            <Avatar name={me.displayName} size="lg" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-xoo-charcoal">{me.displayName}</h2>
              <p className="truncate text-sm text-xoo-grey-500">{me.email}</p>
              <div className="mt-2">
                <RoleBadge role={me.role} />
              </div>
            </div>
          </div>
          <dl className="mt-6 grid gap-4 border-t border-xoo-grey-100 pt-6 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xoo-grey-500">Display name</dt>
              <dd className="mt-1 font-medium text-xoo-charcoal">{me.displayName}</dd>
            </div>
            <div>
              <dt className="text-xoo-grey-500">Email</dt>
              <dd className="mt-1 font-medium break-all text-xoo-charcoal">{me.email}</dd>
            </div>
          </dl>
          <p className="mt-6 text-sm text-xoo-grey-500">
            {isAdmin
              ? 'You can see every member and, in a later release, edit their details.'
              : 'Need something changed? Ask an Admin.'}
          </p>
        </Card>

        <Card className="p-6">
          <h2 className="text-base font-semibold text-xoo-charcoal">What you can do</h2>
          <ul className="mt-4 space-y-3 text-sm">
            <li className="flex items-center gap-3 text-xoo-charcoal">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-success-soft text-success" aria-hidden="true">
                <Icon name="user" className="h-4 w-4" />
              </span>
              View your own profile
            </li>
            <li className={`flex items-center gap-3 ${isAdmin ? 'text-xoo-charcoal' : 'text-xoo-grey-500'}`}>
              <span
                className={`grid h-8 w-8 place-items-center rounded-full ${isAdmin ? 'bg-success-soft text-success' : 'bg-xoo-grey-100 text-xoo-grey-500'}`}
                aria-hidden="true"
              >
                <Icon name={isAdmin ? 'users' : 'lock'} className="h-4 w-4" />
              </span>
              {isAdmin ? 'View the member list' : 'View the member list (Admins only)'}
            </li>
          </ul>
          {isAdmin && (
            <Link
              to="/members"
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Open the member list
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
          )}
        </Card>
      </div>
    </>
  )
}
