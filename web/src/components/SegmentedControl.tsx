// A small "either/or" switch, such as Active / Deleted. It is a group of buttons and
// aria-pressed says which one is on, so it works with a keyboard and a screen reader.
// The white pill behind the chosen option is one element that slides between the options
// (every option is the same width, so it only needs to move by whole steps).
export default function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <div role="group" aria-label={label} className="relative inline-grid auto-cols-fr grid-flow-col rounded-lg bg-xoo-grey-100 p-1">
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-1 rounded-md bg-white shadow-sm transition-transform duration-300 ease-fluid"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`fluid relative rounded-md px-4 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
              on ? 'text-xoo-charcoal' : 'text-xoo-grey-500 hover:text-xoo-charcoal'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
