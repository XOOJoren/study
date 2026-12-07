import { useEffect, useState } from "react";
import { Navigate, useLocation } from 'react-router'
import { getAttendance, type AttendanceResult } from '../../api/attendance.ts'
import AttendanceTable from '../../components/AttendanceTable.tsx'
import EmptyState from '../../components/EmptyState.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import TableSkeleton from '../../components/TableSkeleton.tsx'

// The page is "loading" until the request answers; after that the state is the result itself,
// so one `kind` check below decides what to draw.
type State = { kind: 'loading' } | AttendanceResult

// The Admin's attendance table on /members. This component owns the request and its state, so
// AttendanceTable stays a props-only component (components never import api/).
export default function AttendanceSection() {
  const location = useLocation()
  const [state, setState] = useState<State>({ kind: 'loading' })
  // Bumped by "Try again": changing it re-runs the effect below, which asks the API again.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController() // lets the cleanup cancel a request that is still running
    getAttendance(controller.signal).then((result) => {
      // Ignore an answer that arrives after the page left or the effect re-ran.
      if (!controller.signal.aborted) setState(result)
    })
    return () => controller.abort()
  }, [attempt])

  // The session ended while the page was open: back to sign-in, then back to this same address.
  if (state.kind === 'unauthenticated') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }

  if (state.kind === 'loading') return <TableSkeleton rows={3} label="Loading attendance" />

  // 'forbidden' and 'failed' both show the error card. RequireAdmin already keeps a Member off
  // /members, so a 403 here is the second line of defence, not a normal path.
  if (state.kind === 'forbidden' || state.kind === 'failed') {
    return (
      <ErrorState
        title="We couldn't load the attendance"
        message="Something went wrong on our side. Try again in a moment."
        onRetry={() => {
          setState({ kind: 'loading' }) // show the skeleton again while the retry runs
          setAttempt((n) => n + 1)
        }}
      />
    )
  }

  // From here the kind is 'ok'.
  if (state.rows.length === 0) {
    return <EmptyState icon="clock" title="No check-ins yet" description="Check-ins show up here once someone checks in." />
  }

  return <AttendanceTable rows={state.rows} />
}