import { useId } from 'react'
import Icon from './Icon.tsx'

// A search box with a visible magnifier. The label is for screen readers (the icon and
// the placeholder show sighted users what it is for); type="search" gives phones the
// right keyboard and a clear button.
export default function SearchField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
}) {
  // Not a fixed id, so two search boxes on one page would not share a label.
  const id = useId()
  return (
    <div className="relative w-full sm:w-72">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xoo-grey-500">
        <Icon name="search" className="h-4 w-4" />
      </span>
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="block w-full rounded-lg border border-xoo-grey-500 bg-white py-2 pr-3 pl-9 text-base text-xoo-charcoal placeholder:text-xoo-grey-500 focus:border-brand-600 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-400 sm:text-sm"
      />
    </div>
  )
}
