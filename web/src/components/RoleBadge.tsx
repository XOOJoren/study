// The two roles of the app (design memo section 2). Declared here, not imported from
// the API types, so components stay free of the API layer; the values are the same.
export type RoleName = 'member' | 'admin'

// A role as a small chip. Admin uses the brand tint, Member the neutral grey; the label
// is always the word, so the colour is never the only signal.
export default function RoleBadge({ role }: { role: RoleName }) {
  const style = role === 'admin' ? 'bg-brand-100 text-brand-900' : 'bg-xoo-grey-100 text-xoo-charcoal'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {role === 'admin' ? 'Admin' : 'Member'}
    </span>
  )
}
