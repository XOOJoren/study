import Button from './Button.tsx'
import Modal from './Modal.tsx'
import { useModalClose } from './modalContext.ts'

function Actions({
  confirmLabel,
  busy,
  destructive,
  onConfirm,
}: {
  confirmLabel: string
  busy: boolean
  destructive: boolean
  onConfirm: () => void
}) {
  const close = useModalClose()
  return (
    <div className="mt-6 flex flex-wrap justify-end gap-3">
      <Button type="button" variant="secondary" fullWidth={false} onClick={() => close()} disabled={busy}>
        Cancel
      </Button>
      <Button
        type="button"
        variant={destructive ? 'danger' : 'primary'}
        fullWidth={false}
        onClick={onConfirm}
        busy={busy}
      >
        {busy ? 'Working…' : confirmLabel}
      </Button>
    </div>
  )
}

// A modal for a choice that is not undone by accident, such as a delete. Focus starts on
// Cancel, the safe choice, because it is the first button. It is the shared Modal, so Escape,
// Tab, focus and the animations behave the same as in the edit form. While `busy` (the
// request is running) both buttons are off and Escape does nothing.
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy = false,
  destructive = false,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmLabel: string
  busy?: boolean
  // True for a delete: the confirm button is drawn in the danger style.
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal title={title} description={message} onClose={onCancel} busy={busy} size="sm" showCloseButton={false}>
      <Actions confirmLabel={confirmLabel} busy={busy} destructive={destructive} onConfirm={onConfirm} />
    </Modal>
  )
}
