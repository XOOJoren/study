import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Modal from './Modal.tsx'

// The shared modal on its own: the edit form and the delete confirmation are both built on it.
function Example({ onClose = () => {}, busy = false }: { onClose?: () => void; busy?: boolean }) {
  return (
    <>
      <button>Behind</button>
      <Modal title="Edit thing" description="Change it." onClose={onClose} busy={busy}>
        <input aria-label="First" />
        <button>Second</button>
      </Modal>
    </>
  )
}

describe('Modal', () => {
  it('is a labelled, described modal dialog and focuses the first control in it', () => {
    render(<Example />)
    const dialog = screen.getByRole('dialog', { name: 'Edit thing' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Change it.')
    expect(screen.getByLabelText('First')).toHaveFocus()
  })

  it('Escape asks to close, and nothing happens while busy', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<Example onClose={onClose} busy />)
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled()

    rerender(<Example onClose={onClose} />)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Tab wraps around inside it and never reaches the page behind', async () => {
    const user = userEvent.setup()
    render(<Example />)
    const dialog = screen.getByRole('dialog')
    for (let i = 0; i < 7; i++) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('gives focus back to what opened it', () => {
    const { rerender } = render(<button>Opener</button>)
    screen.getByRole('button', { name: 'Opener' }).focus()
    rerender(
      <>
        <button>Opener</button>
        <Modal title="Edit thing" onClose={() => {}}>
          <input aria-label="First" />
        </Modal>
      </>,
    )
    expect(screen.getByLabelText('First')).toHaveFocus()
    rerender(<button>Opener</button>)
    expect(screen.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })
})

describe('Modal in a browser that does not focus a pressed button (Safari)', () => {
  it('still gives focus back to the control that was pressed to open it', () => {
    const { rerender } = render(<button>Opener</button>)
    const opener = screen.getByRole('button', { name: 'Opener' })
    expect(document.body).toHaveFocus() // nothing is focused: a click did not focus the button
    fireEvent.pointerDown(opener)

    rerender(
      <>
        <button>Opener</button>
        <Modal title="Edit thing" onClose={() => {}}>
          <input aria-label="First" />
        </Modal>
      </>,
    )
    rerender(<button>Opener</button>)
    expect(screen.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })

  it('ignores a press from long ago: a modal opened by a typed address does not steal focus back to it', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { rerender } = render(<button>Old press</button>)
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Old press' }))
      vi.setSystemTime(Date.now() + 5_000) // five seconds later the modal opens on its own

      rerender(
        <>
          <button>Old press</button>
          <Modal title="Edit thing" onClose={() => {}}>
            <input aria-label="First" />
          </Modal>
        </>,
      )
      rerender(<button>Old press</button>)
      expect(screen.getByRole('button', { name: 'Old press' })).not.toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })
})
