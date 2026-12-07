import Card from './Card.tsx'
import Icon, { type IconName } from './Icon.tsx'

// "Nothing here" in words: what is empty and, when there is one, what to do about it.
export default function EmptyState({ icon, title, description }: { icon: IconName; title: string; description?: string }) {
  return (
    <Card className="flex flex-col items-center px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-xoo-grey-100 text-xoo-grey-500" aria-hidden="true">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-xoo-charcoal">{title}</h2>
      {description && <p className="mt-1 max-w-sm text-sm text-xoo-grey-500">{description}</p>}
    </Card>
  )
}
