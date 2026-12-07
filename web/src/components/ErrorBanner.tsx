import type { ReactNode } from 'react'
import Icon from './Icon.tsx'

// A message about the whole form. role="alert" makes screen readers announce it as
// soon as it appears. It carries an icon and words, not only a colour: the danger
// red is close to the brand red, so colour alone would not say "error".
export default function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger ring-1 ring-danger/30"
    >
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}
