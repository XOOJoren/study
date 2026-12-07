import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import Avatar from './Avatar.tsx'
import BrandMark from './BrandMark.tsx'
import Icon, { type IconName } from './Icon.tsx'
import RoleBadge, { type RoleName } from './RoleBadge.tsx'

export type ShellUser = { displayName: string; email: string; role: RoleName }

type NavEntry = { to: string; label: string; icon: IconName; tag?: string }
type NavSection = { heading: string; adminOnly?: boolean; items: NavEntry[] }

// What each role can open. The "Administration" section exists only for an Admin, so a
// Member never sees a link to an Admin screen. That is a convenience: the Go API refuses
// a Member's request for those screens whatever the menu shows (design memo section 6).
const SECTIONS: NavSection[] = [
  { heading: 'Account', items: [{ to: '/profile', label: 'Profile', icon: 'user' }] },
  { heading: 'Administration', adminOnly: true, items: [{ to: '/members', label: 'Members', icon: 'users', tag: 'Admin' }] },
]

const LG_PX = 1024 // Tailwind's lg breakpoint, where the permanent sidebar replaces the drawer

function NavLinks({ role, onNavigate }: { role: RoleName; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="mt-8 space-y-6">
      {SECTIONS.filter((s) => !s.adminOnly || role === 'admin').map((section) => (
        <div key={section.heading}>
          <p className="px-3 text-xs font-semibold tracking-wider text-xoo-grey-300 uppercase">{section.heading}</p>
          <ul className="mt-2 space-y-1">
            {section.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-[color,background-color,transform] duration-200 ease-fluid motion-safe:hover:translate-x-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                      isActive ? 'bg-white/15 text-white' : 'text-xoo-grey-300 hover:bg-white/10 hover:text-white'
                    }`
                  }
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {item.tag && (
                    <span className="ml-auto rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white uppercase">
                      {item.tag}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

// The frame around every signed-in screen: a charcoal sidebar with the navigation (a
// drawer on narrow screens), a top bar with who is signed in (and `actions`, such as Sign out,
// which a component here may not build itself because it needs the API), and the screen itself.
export default function AppShell({ user, actions, children }: { user: ShellUser; actions?: ReactNode; children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  // Escape closes the drawer, and so does growing the window to the size where the
  // permanent sidebar takes over (otherwise the page behind would stay locked).
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false)
    const onResize = () => window.innerWidth >= LG_PX && setDrawerOpen(false)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [drawerOpen])

  // Keyboard focus follows the drawer: into it when it opens, back to the menu button
  // when it closes.
  useEffect(() => {
    if (drawerOpen) closeButton.current?.focus()
    else if (wasOpen.current) menuButton.current?.focus()
    wasOpen.current = drawerOpen
  }, [drawerOpen])

  return (
    <div className="min-h-screen bg-xoo-grey-50 text-xoo-charcoal lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a
        href="#main"
        inert={drawerOpen}
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-600"
      >
        Skip to content
      </a>

      <aside className="hidden bg-xoo-charcoal p-4 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="px-1 pt-2">
          <BrandMark tone="light" />
        </div>
        <NavLinks role={user.role} />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          {/* A plain div: the dialog role is not allowed on an <aside> element. */}
          <div
            id="main-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Main menu"
            className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-xoo-charcoal p-4 text-white shadow-xl"
          >
            <div className="flex items-center justify-between px-1 pt-2">
              <BrandMark tone="light" />
              <button
                ref={closeButton}
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="fluid grid h-9 w-9 place-items-center rounded-lg text-xoo-grey-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <Icon name="close" />
              </button>
            </div>
            <NavLinks role={user.role} onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      {/* While the drawer is open the rest of the page is inert: not clickable, not
          focusable, hidden from screen readers. */}
      <div className="flex min-h-screen min-w-0 flex-col" inert={drawerOpen}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-xoo-grey-200 bg-white px-4 sm:px-6">
          <button
            ref={menuButton}
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            aria-expanded={drawerOpen}
            aria-controls="main-menu"
            className="fluid grid h-10 w-10 place-items-center rounded-lg text-xoo-charcoal hover:bg-xoo-grey-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 lg:hidden"
          >
            <Icon name="menu" />
          </button>
          <div className="ml-auto flex items-center gap-3">
            {/* No name or email here: this bar is loaded once with GET /api/me, so after an edit it
                would show the old name until a reload. The name and email are on the screens that
                read them fresh (the member list, the profile). */}
            <RoleBadge role={user.role} />
            <Avatar name={user.displayName} />
            {actions}
          </div>
        </header>
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  )
}
