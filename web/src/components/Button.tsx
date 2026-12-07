import type { ComponentPropsWithRef } from 'react'
import { buttonClasses, type ButtonVariant } from './buttonStyles.ts'
import Icon from './Icon.tsx'

// ComponentPropsWithRef so a page can pass `ref` (React 19 treats ref as a normal
// prop, so it reaches the <button> through ...rest).
type ButtonProps = ComponentPropsWithRef<'button'> & {
  // True while the action it starts is running: the button is disabled so a second
  // click cannot send a second request, aria-busy tells assistive technology, and a
  // spinner shows the same thing to everyone else.
  busy?: boolean
  variant?: ButtonVariant
  // True (the default) fills the width of its container, as a form's submit button does.
  // Pass false for a button that sits in a row with others.
  fullWidth?: boolean
}

// The button. Its looks are in buttonStyles.ts so a link can share them.
export default function Button({
  busy,
  disabled,
  children,
  variant = 'primary',
  fullWidth = true,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClasses(variant, fullWidth)}
    >
      {busy && <Icon name="spinner" className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}
