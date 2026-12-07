import { useState } from 'react'
import FormField, { type FormFieldProps } from './FormField.tsx'
import Icon from './Icon.tsx'

// A password input with a show/hide button. The button is a real <button> with a
// name that says what it will do, and aria-pressed says whether the password is
// currently visible, so it works with a keyboard and a screen reader.
export default function PasswordField(props: Omit<FormFieldProps, 'type' | 'trailing'>) {
  const [visible, setVisible] = useState(false)
  return (
    <FormField
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          disabled={props.disabled}
          className="fluid absolute inset-y-0 right-0 flex items-center rounded-r-lg px-3 text-xoo-grey-500 hover:text-xoo-charcoal focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600"
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} />
        </button>
      }
    />
  )
}
