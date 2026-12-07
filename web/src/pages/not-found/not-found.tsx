import { useEffect } from 'react'
import { Link } from 'react-router'
import BrandMark from '../../components/BrandMark.tsx'
import { buttonClasses } from '../../components/buttonStyles.ts'

// Any URL that is not a screen.
export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page not found · IST Member Portal'
  }, [])
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-xoo-grey-50 px-6 text-center">
      <BrandMark />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-xoo-charcoal">Page not found</h1>
        <p className="mt-1 text-sm text-xoo-grey-500">There is nothing at this address.</p>
      </div>
      <Link to="/login" className={buttonClasses('primary')}>
        Go to sign in
      </Link>
    </main>
  )
}
