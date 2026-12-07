import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Button from './Button.tsx'

describe('Button', () => {
  it('has the fluid interaction style and no spinner when idle', () => {
    render(<Button>Save</Button>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveClass('fluid')
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button.querySelector('svg')).toBeNull()
  })

  it('while busy it shows a spinner, says so to assistive technology, and cannot be pressed again', async () => {
    const onClick = vi.fn()
    render(
      <Button busy onClick={onClick}>
        Saving…
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Saving…' }) // the spinner adds no name
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button.querySelector('svg')).toHaveClass('animate-spin')
    await userEvent.setup().click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
})
