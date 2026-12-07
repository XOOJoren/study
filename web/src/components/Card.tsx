import type { ReactNode } from 'react'

// The white surface every block of a dashboard sits on.
export default function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl bg-white shadow-sm ring-1 ring-xoo-grey-200 ${className}`}>{children}</section>
}
