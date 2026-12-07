import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import Icon from './Icon.tsx'
import { CloseContext } from './modalContext.ts'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
const EXIT_MS = 160 // the length of the modal-out animation in styles/index.css

// Safari does not focus a button or a link when it is clicked, so after a mouse click the
// page, not the button, is the active element, and "give focus back to what opened the modal"
// would have nothing to give it to. The control that was last pressed is remembered for a
// moment, so focus can still go back to it. A press older than a second is ignored: a modal
// opened by a typed address was not opened by that old press.
let lastPress: { element: HTMLElement; at: number } | null = null
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (event) => {
      const element = (event.target as Element | null)?.closest?.<HTMLElement>('a[href], button, [tabindex]')
      lastPress = element ? { element, at: Date.now() } : null
    },
    true,
  )
}
function openerOf(active: Element | null): HTMLElement | null {
  if (active instanceof HTMLElement && active !== document.body) return active
  return lastPress && Date.now() - lastPress.at < 1000 ? lastPress.element : null
}

// Animations run only when the person has not asked for less motion. Without matchMedia
// (the tests) the modal closes at once.
function canAnimate() {
  return typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// A real modal dialog, the one pattern behind the edit form and the delete confirmation:
//   - role="dialog" with aria-modal, a name (the title) and a description;
//   - focus moves in when it opens, to the first field or button inside it; Escape closes it,
//     and Tab and Shift+Tab stay inside it;
//   - when it closes, focus goes back to what opened it, if that is still on the page;
//   - the page behind does not scroll, and clicking the dimmed area closes it;
//   - while `busy` (a request is running) it cannot be closed and its controls stay put.
export default function Modal({
  title,
  description,
  onClose,
  busy = false,
  size = 'md',
  showCloseButton = true,
  children,
}: {
  title: string
  description?: string
  onClose: () => void
  busy?: boolean
  size?: 'sm' | 'md'
  showCloseButton?: boolean
  children: ReactNode
}) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const pressedOnBackdrop = useRef(false)
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const latest = useRef({ onClose, busy })
  useEffect(() => {
    latest.current = { onClose, busy } // read by the handlers below, which run after a render
  })

  const requestClose = useCallback((force = false) => {
    if (closingRef.current || (latest.current.busy && !force)) return
    closingRef.current = true
    if (!canAnimate()) {
      latest.current.onClose()
      return
    }
    setClosing(true)
    window.setTimeout(() => latest.current.onClose(), EXIT_MS)
  }, [])

  // Focus in on open, back out on close.
  useEffect(() => {
    const opener = openerOf(document.activeElement)
    const dialog = dialogRef.current
    if (dialog && !dialog.contains(document.activeElement)) {
      const first = contentRef.current?.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? dialog).focus()
    }
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  // The page behind stays put. The scrollbar's width is kept so nothing shifts sideways.
  useEffect(() => {
    const { overflow, paddingRight } = document.body.style
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
    return () => {
      document.body.style.overflow = overflow
      document.body.style.paddingRight = paddingRight
    }
  }, [])

  // A control that turns off while it has focus drops it: keep focus inside the dialog.
  useEffect(() => {
    if (busy) dialogRef.current?.focus()
  }, [busy])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const dialog = dialogRef.current
      if (!dialog) return
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!first || !dialog.contains(active)) {
        // Nothing to focus (the controls are off) or focus is somewhere behind the dialog.
        event.preventDefault()
        ;(first ?? dialog).focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  return (
    <CloseContext.Provider value={requestClose}>
      <div className="fixed inset-0 z-50">
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-xoo-grey-900/60 backdrop-blur-[2px] ${closing ? 'animate-backdrop-out' : 'animate-backdrop-in'}`}
        />
        {/* The dimmed area around the panel: a press that starts and ends here closes the modal. */}
        <div
          className="absolute inset-0 grid place-items-center overflow-y-auto p-4"
          onMouseDown={(e) => {
            pressedOnBackdrop.current = e.target === e.currentTarget
          }}
          onClick={(e) => {
            if (pressedOnBackdrop.current && e.target === e.currentTarget) requestClose()
            pressedOnBackdrop.current = false
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descriptionId : undefined}
            tabIndex={-1}
            className={`w-full ${size === 'sm' ? 'max-w-md' : 'max-w-lg'} rounded-xl bg-white p-6 shadow-lg ring-1 ring-xoo-grey-200 focus:outline-none ${closing ? 'animate-modal-out' : 'animate-modal-in'}`}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id={titleId} className="text-lg font-semibold text-xoo-charcoal">
                {title}
              </h2>
              {showCloseButton && (
                <button
                  type="button"
                  aria-label="Close"
                  disabled={busy}
                  onClick={() => requestClose()}
                  className="fluid -mt-1 -mr-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xoo-grey-500 hover:bg-xoo-grey-100 hover:text-xoo-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
            {description && (
              <p id={descriptionId} className="mt-2 text-sm text-xoo-grey-500">
                {description}
              </p>
            )}
            <div ref={contentRef}>{children}</div>
          </div>
        </div>
      </div>
    </CloseContext.Provider>
  )
}
