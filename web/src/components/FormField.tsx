import type { ReactNode, Ref } from 'react'

export type FormFieldProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'email' | 'password'
  autoComplete?: string
  // The message shown under the field. Setting it also marks the field invalid
  // for assistive technology (aria-invalid, aria-describedby).
  error?: string
  disabled?: boolean
  inputRef?: Ref<HTMLInputElement>
  // Something drawn inside the right edge of the input, such as a show/hide button.
  trailing?: ReactNode
}

// A visible label, an input and its error message. Placeholder-only fields lose
// their label as soon as you type, so the label is always on the page.
export default function FormField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
  error,
  disabled,
  inputRef,
  trailing,
}: FormFieldProps) {
  const errorId = `${id}-error`
  // The border is xoo-grey-500 (5.1:1 on white), not a lighter grey: the edge of a
  // field has to reach 3:1 against the page to be seen (WCAG 1.4.11).
  const border = error ? 'border-danger' : 'border-xoo-grey-500'
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-xoo-charcoal">
        {label}
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          ref={inputRef}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          disabled={disabled}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          // text-base on phones, text-sm from the sm breakpoint: iOS Safari zooms the
          // whole page when an input smaller than 16 px gets focus.
          className={`block w-full rounded-lg border bg-white px-3 py-2.5 text-base sm:text-sm text-xoo-charcoal focus:border-brand-600 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-400 disabled:bg-xoo-grey-100 disabled:text-xoo-grey-500 ${border} ${trailing ? 'pr-11' : ''}`}
        />
        {trailing}
      </div>
      {error && (
        <p id={errorId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
