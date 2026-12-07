import type { Ref } from 'react'

export type SelectFieldProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  // The message shown under the control. Setting it also marks it invalid for assistive technology.
  error?: string
  // Why the control is locked, shown under it and tied to it with aria-describedby.
  hint?: string
  disabled?: boolean
  selectRef?: Ref<HTMLSelectElement>
}

// A visible label and a native <select>: it works with a keyboard and a screen reader
// without extra code. Same look as FormField, so a form mixes the two.
export default function SelectField({ id, label, value, onChange, options, error, hint, disabled, selectRef }: SelectFieldProps) {
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined
  const border = error ? 'border-danger' : 'border-xoo-grey-500'
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-xoo-charcoal">
        {label}
      </label>
      <select
        id={id}
        ref={selectRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-base text-xoo-charcoal focus:border-brand-600 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-400 disabled:bg-xoo-grey-100 disabled:text-xoo-grey-500 sm:text-sm ${border}`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-xoo-grey-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
