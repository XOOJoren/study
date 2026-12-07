import { createContext, useContext } from 'react'

// Lets anything inside a modal close it the same way the Close button and Escape do, so the
// exit animation always plays. `force` closes even while the modal is `busy` (used right
// after a save has finished). It lives in its own file because a file that exports a
// component should export only components.
export const CloseContext = createContext<(force?: boolean) => void>(() => {})
export const useModalClose = () => useContext(CloseContext)
