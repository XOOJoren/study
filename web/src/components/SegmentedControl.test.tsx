import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import SegmentedControl from './SegmentedControl.tsx'

const OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'deleted', label: 'Deleted' },
] as const

// The pill behind the chosen option is one element that slides: its position is the option's index.
const pill = (group: HTMLElement) => group.querySelector<HTMLElement>('span[aria-hidden="true"]')!

describe('SegmentedControl', () => {
  it('says which option is on, and the pill sits under it', () => {
    const { rerender } = render(<SegmentedControl label="Show members" options={[...OPTIONS]} value="active" onChange={() => {}} />)
    const group = screen.getByRole('group', { name: 'Show members' })
    expect(screen.getByRole('button', { name: 'Active' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Deleted' })).toHaveAttribute('aria-pressed', 'false')
    expect(pill(group).style.transform).toBe('translateX(0%)')

    rerender(<SegmentedControl label="Show members" options={[...OPTIONS]} value="deleted" onChange={() => {}} />)
    expect(pill(group).style.transform).toBe('translateX(100%)') // the same element moved, it was not replaced
    expect(screen.getByRole('button', { name: 'Deleted' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('tells the page which option was chosen', async () => {
    const onChange = vi.fn()
    render(<SegmentedControl label="Show members" options={[...OPTIONS]} value="active" onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Deleted' }))
    expect(onChange).toHaveBeenCalledWith('deleted')
  })
})
