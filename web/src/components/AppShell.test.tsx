import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import AppShell, { type ShellUser } from './AppShell.tsx'

const admin: ShellUser = { displayName: 'Aiko Tanaka', email: 'aiko.tanaka@example.com', role: 'admin' }
const member: ShellUser = { displayName: 'Ben Reyes', email: 'ben.reyes@example.com', role: 'member' }

function renderShell(user: ShellUser = admin) {
  return render(
    <MemoryRouter initialEntries={['/profile']}>
      <AppShell user={user}>
        <h1>Screen</h1>
      </AppShell>
    </MemoryRouter>,
  )
}

// On narrow screens the sidebar is a drawer. These tests cover how it behaves for a keyboard
// or a screen reader, which is where a drawer usually goes wrong.
describe('AppShell', () => {
  it('shows the role and the screen, and no name or email in the top bar', () => {
    renderShell(member)

    expect(screen.getByRole('heading', { name: 'Screen' })).toBeInTheDocument()
    expect(screen.getByText('Member')).toBeInTheDocument()
    expect(screen.getByRole('main')).toBeInTheDocument()
    // The bar is loaded once, so a name or email here would be stale after an edit; the screens
    // that read them fresh show them instead.
    expect(screen.queryByText('Ben Reyes')).not.toBeInTheDocument()
    expect(screen.queryByText('ben.reyes@example.com')).not.toBeInTheDocument()
  })

  it('shows the actions it is given in the top bar, and nothing extra when there are none', () => {
    const { unmount } = renderShell()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    unmount()

    render(
      <MemoryRouter>
        <AppShell user={admin} actions={<button type="button">Sign out</button>}>
          <h1>Screen</h1>
        </AppShell>
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('has a skip link to the main content', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main')
  })

  it('the menu only lists the Admin section for an Admin', () => {
    const { unmount } = renderShell(admin)
    expect(screen.getByText('Administration')).toBeInTheDocument()
    unmount()

    renderShell(member)
    expect(screen.queryByText('Administration')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /members/i })).not.toBeInTheDocument()
  })

  it('opens the drawer as a modal dialog, moves focus into it, and makes the page behind inert', async () => {
    const user = userEvent.setup()
    renderShell()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))

    const dialog = screen.getByRole('dialog', { name: 'Main menu' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Close menu' })).toHaveFocus()
    expect(within(dialog).getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    expect(screen.getByRole('main').closest('[inert]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps the skip link out of reach while the drawer is open, so Tab cannot leave the dialog', async () => {
    const user = userEvent.setup()
    renderShell()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip.closest('[inert]')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(skip.closest('[inert]')).not.toBeNull()

    await user.keyboard('{Escape}')
    expect(skip.closest('[inert]')).toBeNull()
  })

  it('Escape closes the drawer and puts focus back on the menu button', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.click(screen.getByRole('button', { name: 'Open menu' }))

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
    expect(screen.getByRole('main').closest('[inert]')).toBeNull()
  })

  it('the Close button and choosing a link both close the drawer', async () => {
    const user = userEvent.setup()
    renderShell()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await user.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Profile' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('growing the window to desktop size closes the drawer, so the page is never left locked', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.click(screen.getByRole('button', { name: 'Open menu' }))

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    fireEvent(window, new Event('resize'))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main').closest('[inert]')).toBeNull()
  })
})
