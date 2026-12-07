// The app's mark: the "IST / MP" tile and the name. `tone` is the surface it sits on:
// "light" for a dark surface (white name), "dark" for a light one.
export default function BrandMark({ tone = 'dark' }: { tone?: 'light' | 'dark' }) {
  return (
    <div className="flex items-center gap-3">
      {/* Two stacked words in a 40 px square. At text-sm "IST MP" wraps by itself and
          touches the edges, so the break is explicit and the type is sized to fit. */}
      <div
        className="grid h-10 w-10 shrink-0 place-content-center rounded-lg bg-brand-600 text-center text-[11px] font-bold leading-[1.15] tracking-wide text-white"
        aria-hidden="true"
      >
        IST
        <br />
        MP
      </div>
      <span className={`text-base font-semibold ${tone === 'light' ? 'text-white' : 'text-xoo-charcoal'}`}>
        IST Member Portal
      </span>
    </div>
  )
}
