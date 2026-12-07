import type { IconType } from 'react-icons'
import {
  LuArrowRight,
  LuCalendar,
  LuCheck,
  LuCircleAlert,
  LuClock,
  LuEye,
  LuEyeOff,
  LuLoaderCircle,
  LuLock,
  LuMail,
  LuLogOut,
  LuMenu,
  LuPencil,
  LuSearch,
  LuShield,
  LuTrash2,
  LuUndo2,
  LuUser,
  LuUserPlus,
  LuUsers,
  LuX,
} from 'react-icons/lu'

// The icons the app uses, from the Lucide set in React Icons (react-icons, MIT). Each one is
// imported by name, so only these ship with the page; they are inline SVG, with no font and
// no extra request, and take their colour from the text around them. The rest of the app
// asks for an icon by these short names, so changing the set means changing this file only.
const ICONS = {
  user: LuUser,
  userPlus: LuUserPlus,
  users: LuUsers,
  menu: LuMenu,
  logout: LuLogOut,
  close: LuX,
  search: LuSearch,
  shield: LuShield,
  clock: LuClock,
  calendar: LuCalendar,
  mail: LuMail,
  lock: LuLock,
  alert: LuCircleAlert,
  arrowRight: LuArrowRight,
  edit: LuPencil,
  delete: LuTrash2,
  restore: LuUndo2,
  check: LuCheck,
  spinner: LuLoaderCircle,
  eye: LuEye,
  eyeOff: LuEyeOff,
} satisfies Record<string, IconType>

export type IconName = keyof typeof ICONS

// Decorative by default (aria-hidden): the words next to an icon carry the meaning.
export default function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  const Glyph = ICONS[name]
  return <Glyph className={className} aria-hidden="true" focusable="false" />
}
