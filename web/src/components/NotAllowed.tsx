import { useEffect } from 'react'
import { Link } from 'react-router'
import { buttonClasses } from './buttonStyles.ts'
import Card from './Card.tsx'
import Icon from './Icon.tsx'

// What a Member sees when they open an Admin screen (memo UC4, refused case): the URL
// stays where it is, nothing from the Admin screen is loaded, and there is a way back.
// This is the screen's half of the refusal. The Go API refuses the same request with a
// 403 on its own, which is the half that counts (memo section 6).
export default function NotAllowed() {
  useEffect(() => {
    document.title = 'Not allowed · IST Member Portal'
  }, [])
  return (
    <Card className="flex flex-col items-center px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-warning-soft text-warning" aria-hidden="true">
        <Icon name="lock" className="h-7 w-7" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-xoo-charcoal">Not allowed</h1>
      <p className="mt-2 max-w-sm text-sm text-xoo-grey-500">
        This page is for Admins. You are signed in as a Member, so nothing was loaded.
      </p>
      <Link to="/profile" className={`mt-6 ${buttonClasses('primary')}`}>
        Back to your profile
      </Link>
    </Card>
  )
}
