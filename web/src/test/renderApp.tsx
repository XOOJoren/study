import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import App from '../App.tsx'
import Where from './Where.tsx'

// The whole app, with all its routes and guards, opened at `url`.
export function renderApp(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Where />
      <App />
    </MemoryRouter>,
  )
}
