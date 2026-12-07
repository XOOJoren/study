import Button from './Button.tsx'
import Icon from './Icon.tsx'

export default function CheckButton({
  onCheckIn,
  busy = false,
  checkedIn = false,
}: {
  onCheckIn: () => void
  busy?: boolean // true while the request runs: Button disables itself and shows a spinner
  checkedIn?: boolean // true once this visit has checked in: the button goes off and says so
}) {
  return (
    <Button type="button" fullWidth={false} busy={busy} disabled={checkedIn} onClick={onCheckIn}>
      {!busy && <Icon name="clock" className="h-4 w-4" />}
      {checkedIn ? 'Checked in' : 'Check in'}
    </Button>
  )
}