import { useState } from 'react'
import type { Member } from '../../api/types.ts'
import Modal from '../../components/Modal.tsx'
import { useModalClose } from '../../components/modalContext.ts'
import EditMemberForm, { type EditStage } from './edit-member-form.tsx'

// What the modal says at each step of an edit.
const STAGE_WORDS: Record<EditStage, { title: string; description: string }> = {
  edit: { title: 'Edit member', description: 'Change the name, email or role. Only what you change is saved.' },
  review: { title: 'Save these changes?', description: 'Check what will change. Nothing is saved until you confirm.' },
  saved: { title: 'Member updated', description: 'The changes are saved.' },
}

// UC5 and UC6: the modal that edits one member. It opens over the member list (the URL is
// /members/:id/edit, so a link, the back button and a reload all keep working), and the list
// behind it is the source of the member, since the API has no "get one member" call.
export default function EditMemberModal({
  member,
  currentUserId,
  csrfToken,
  onClose,
  onSaved,
  onBlocked,
}: {
  member: Member
  currentUserId: number
  csrfToken: string
  onClose: () => void
  onSaved: (member: Member) => void
  onBlocked: (reason: 'unauthenticated' | 'forbidden') => void
}) {
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<EditStage>('edit')
  const words = STAGE_WORDS[stage]
  return (
    <Modal
      title={words.title}
      description={words.description}
      onClose={onClose}
      busy={busy}
    >
      <EditMemberForm
        member={member}
        currentUserId={currentUserId}
        csrfToken={csrfToken}
        onSaved={onSaved}
        onBlocked={onBlocked}
        onBusyChange={setBusy}
        onStageChange={setStage}
      />
    </Modal>
  )
}

function BackButton() {
  const close = useModalClose()
  return (
    <button
      type="button"
      onClick={() => close()}
      className="fluid mt-6 w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 hover:shadow-md hover:shadow-brand-600/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:w-auto"
    >
      Back to members
    </button>
  )
}

// For an address that names no member: /members/abc/edit, or an id that is not in the list.
export function MemberNotFoundModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Not found" description="There is no member at this address." onClose={onClose} size="sm">
      <BackButton />
    </Modal>
  )
}
