import BrandMark from './BrandMark.tsx'

// The charcoal side panel of the split-screen sign-in. It is decoration: it is
// hidden below the lg breakpoint, where the page shows only the form with a small
// BrandMark above it.
export default function BrandPanel() {
  return (
    <aside className="hidden flex-col justify-between bg-xoo-charcoal p-12 text-white lg:flex">
      <BrandMark tone="light" />
      <div>
        <div className="h-1 w-12 rounded bg-brand-500" aria-hidden="true" />
        <p className="mt-6 text-3xl font-semibold leading-snug tracking-tight">
          Your members,
          <br />
          in one place.
        </p>
        <p className="mt-3 max-w-xs text-sm text-xoo-grey-300">
          Sign in with the account your Admin created for you.
        </p>
      </div>
      <p className="text-xs text-xoo-grey-300">Sessions last 9 hours.</p>
    </aside>
  )
}
