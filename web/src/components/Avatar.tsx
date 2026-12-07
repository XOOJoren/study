import { initials } from '../lib/format.ts'

const SIZES = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-20 w-20 text-2xl' }

// A circle with the person's initials. It is decoration: the name is always written
// next to it, so it is hidden from screen readers.
export default function Avatar({ name, size = 'md' }: { name: string; size?: keyof typeof SIZES }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-900 ${SIZES[size]}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}
