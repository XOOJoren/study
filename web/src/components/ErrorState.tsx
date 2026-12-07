import Button from './Button.tsx'
import Card from './Card.tsx'
import Icon from './Icon.tsx'

// A failed request, in plain words. It never shows a status code or technical detail:
// those go to the server's log, not to the person using the page (memo S13). role="alert"
// makes screen readers announce it when it appears.
export default function ErrorState({
  title,
  message,
  onRetry,
  as: Heading = 'h2',
}: {
  title: string
  message: string
  onRetry?: () => void
  // 'h1' when the error is the whole screen (no page title above it), 'h2' under a title.
  as?: 'h1' | 'h2'
}) {
  return (
    <Card className="flex flex-col items-center px-6 py-12 text-center">
      <div role="alert" className="flex flex-col items-center">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-danger-soft text-danger" aria-hidden="true">
          <Icon name="alert" className="h-6 w-6" />
        </span>
        <Heading className="mt-4 text-base font-semibold text-xoo-charcoal">{title}</Heading>
        <p className="mt-1 max-w-sm text-sm text-xoo-grey-500">{message}</p>
      </div>
      {onRetry && (
        <div className="mt-5">
          <Button type="button" variant="secondary" fullWidth={false} onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </Card>
  )
}
