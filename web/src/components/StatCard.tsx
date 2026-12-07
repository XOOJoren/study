import Card from './Card.tsx'
import Icon, { type IconName } from './Icon.tsx'

// One number (or word) with a label and an icon chip, for the top of a dashboard. The
// optional hint is a second, quieter line.
export default function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: IconName
  label: string
  value: number | string
  hint?: string
}) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600" aria-hidden="true">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <div className="min-w-0">
        <p className="text-sm text-xoo-grey-500">{label}</p>
        <p className="truncate text-2xl font-semibold tracking-tight text-xoo-charcoal tabular-nums">{value}</p>
        {hint && <p className="text-xs text-xoo-grey-500">{hint}</p>}
      </div>
    </Card>
  )
}
