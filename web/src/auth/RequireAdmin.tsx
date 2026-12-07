import { Outlet } from 'react-router'
import NotAllowed from '../components/NotAllowed.tsx'
import { useMe } from './AuthContext.ts'

// Guards the Admin screens. A Member gets the "Not allowed" screen at the same URL and
// the screen underneath is never rendered, so it never asks the API for any Admin data
// (memo UC4, refused case; abuse case S1 and URL test U3).
// A convenience, not the protection: the Go API answers a Member's request for the same
// data with a 403 by itself (memo section 6), and the screens handle that too.
export default function RequireAdmin() {
  const me = useMe()
  return me.role === 'admin' ? <Outlet /> : <NotAllowed />
}
