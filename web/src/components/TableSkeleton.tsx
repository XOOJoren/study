import Card from './Card.tsx'

const BAR = 'rounded bg-xoo-grey-100'

// Grey placeholders shown while a list is loading, laid out like the real thing (a header
// band, then rows with an avatar, name, email, role chip, date and actions) so the page does
// not jump when the rows arrive. `withStats` adds the two number cards the Active view shows
// above the table. Screen readers get one sentence instead of the grey shapes.
export default function TableSkeleton({
  rows = 5,
  label,
  withStats = false,
}: {
  rows?: number
  label: string
  withStats?: boolean
}) {
  return (
    <div aria-busy="true" role="status">
      <span className="sr-only">{label}</span>
      <div className="animate-pulse" aria-hidden="true">
        {withStats && (
          <div className="mb-6 grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <Card key={i} className="flex items-center gap-4 p-5">
                <span className="h-12 w-12 shrink-0 rounded-lg bg-xoo-grey-100" />
                <div className="space-y-2">
                  <span className={`block h-3 w-16 ${BAR}`} />
                  <span className={`block h-6 w-10 ${BAR}`} />
                </div>
              </Card>
            ))}
          </div>
        )}
        <Card className="overflow-hidden">
          <div className="h-10 bg-xoo-grey-50" />
          <div className="divide-y divide-xoo-grey-100">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                <span className="h-8 w-8 shrink-0 rounded-full bg-xoo-grey-100" />
                <span className={`h-3 w-32 ${BAR}`} />
                <span className={`hidden h-3 w-48 sm:block ${BAR}`} />
                <span className="hidden h-5 w-16 rounded-full bg-xoo-grey-100 sm:block" />
                <span className="ml-auto h-8 w-24 rounded-lg bg-xoo-grey-100" />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}
