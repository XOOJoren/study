export type ButtonVariant = 'primary' | 'secondary' | 'danger'

// The pieces every button shares. `fluid` (styles/index.css) makes it rise on hover and
// squeeze while pressed.
const BASE =
  'fluid inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60'

const VARIANTS: Record<ButtonVariant, string> = {
  // brand-600 is the darker red because white text on the plain brand red is only
  // 3.99:1; on brand-600 it is 5.56:1. The shadow grows with the lift.
  primary:
    'bg-brand-600 text-white shadow-sm hover:bg-brand-700 hover:shadow-md hover:shadow-brand-600/30 disabled:shadow-none',
  // For the safe choice next to a primary one (Cancel) and for quiet actions (Try again).
  secondary: 'bg-white text-xoo-charcoal ring-1 ring-xoo-grey-300 hover:bg-xoo-grey-50',
  // Outlined, not filled: the brand is red too (danger is 5.39:1, brand-600 5.56:1), so a
  // solid danger button would look the same as the primary one. It fills on hover.
  danger:
    'bg-white text-danger ring-1 ring-danger/40 hover:bg-danger hover:text-white hover:ring-danger focus-visible:outline-danger',
}

// Classes for a button. Also used for a <Link> that looks like one, which cannot be a <Button>.
export function buttonClasses(variant: ButtonVariant = 'primary', fullWidth = false) {
  return `${BASE} ${VARIANTS[variant]}${fullWidth ? ' w-full' : ''}`
}
