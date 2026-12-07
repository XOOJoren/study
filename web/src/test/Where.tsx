import { useLocation } from 'react-router'

// Shows the current URL, so a test can check where a redirect went.
export default function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}
