import { createContext, useContext } from 'react'
import type { Me } from '../api/types.ts'

// The signed-in user, available to every screen inside RequireAuth. It is there to show
// the right things (a name, the right menu, the Admin screens): the Go API still checks
// the session and the role on every request, whatever this says.
export const AuthContext = createContext<Me | null>(null)

export function useMe(): Me {
  const me = useContext(AuthContext)
  if (!me) throw new Error('useMe was used outside RequireAuth')
  return me
}
