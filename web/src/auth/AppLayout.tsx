import { Outlet } from 'react-router'
import AppShell from '../components/AppShell.tsx'
import { useMe } from './AuthContext.ts'
import SignOutButton from './SignOutButton.tsx'

// The frame (sidebar, top bar) around every signed-in screen, filled with who is signed in.
export default function AppLayout() {
  const me = useMe()
  return (
    <AppShell user={me} actions={<SignOutButton />}>
      <Outlet />
    </AppShell>
  )
}
