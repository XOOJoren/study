import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Icon, { type IconName } from './Icon.tsx'

// Every icon name the app asks for draws an SVG, decorative for assistive technology (the
// words beside it carry the meaning), and takes the size it is given.
const NAMES: IconName[] = [
  'user', 'users', 'menu', 'close', 'search', 'shield', 'clock', 'calendar', 'mail', 'lock',
  'alert', 'arrowRight', 'edit', 'delete', 'restore', 'check', 'spinner', 'eye', 'eyeOff', 'logout',
]

describe('Icon', () => {
  it.each(NAMES)('%s draws an SVG that is hidden from screen readers', (name) => {
    const { container } = render(<Icon name={name} className="h-4 w-4" />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveClass('h-4', 'w-4')
    expect(svg?.querySelector('path, circle, rect, line, polyline')).not.toBeNull() // it has a drawing
  })

  it('the icons are different drawings', () => {
    const drawings = NAMES.map((name) => render(<Icon name={name} />).container.innerHTML)
    expect(new Set(drawings).size).toBe(NAMES.length)
  })
})
