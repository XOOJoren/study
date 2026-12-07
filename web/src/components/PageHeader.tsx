import type { ReactNode } from 'react'

// The title block at the top of every screen inside the app shell. The h1 is the only
// one on the page, so a screen reader user can find where the screen starts.
export default function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-xoo-charcoal">{title}</h1>
        {description && <p className="mt-1 text-sm text-xoo-grey-500">{description}</p>}
      </div>
      {actions}
    </div>
  )
}
