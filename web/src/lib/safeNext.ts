// Where to go after signing in when the URL says `?next=...`.
//
// `next` comes from the address bar, so anyone can put anything in it, for example
// a link that signs you in and then sends you to another site (an open redirect).
// The rule is the one in design memo Appendix A: it must start with a single `/`,
// its second character must not be `/` or `\`, and it must be a known screen.
// Anything else is ignored and the user lands on the default.

export const AFTER_LOGIN = '/profile'

// The screens a signed-in user can be sent to (memo Appendix A, "Screen URLs").
// Exact matches only: no query string, no fragment, no encoded tricks.
const KNOWN_SCREENS = new Set(['/profile', '/members'])
const EDIT_MEMBER = /^\/members\/\d+\/edit$/

export function safeNext(next: string | null | undefined): string {
  if (!next) return AFTER_LOGIN
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return AFTER_LOGIN
  if (KNOWN_SCREENS.has(next) || EDIT_MEMBER.test(next)) return next
  return AFTER_LOGIN
}
