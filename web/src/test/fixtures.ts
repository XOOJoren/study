import type { Me, Member } from '../api/types.ts'

// Midday UTC timestamps, so the calendar day is the same in almost every time zone.
const ISO = (day: string) => `${day}T12:00:00Z`

export const aiko: Me = {
  id: 1,
  email: 'aiko.tanaka@example.com',
  displayName: 'Aiko Tanaka',
  role: 'admin',
  createdAt: ISO('2026-10-01'),
  csrfToken: 'csrf-aiko',
  sessionExpiresAt: '2026-10-09T09:30:00Z',
}

export const ben: Me = {
  id: 2,
  email: 'ben.reyes@example.com',
  displayName: 'Ben Reyes',
  role: 'member',
  createdAt: ISO('2026-10-07'),
  csrfToken: 'csrf-ben',
  sessionExpiresAt: '2026-10-09T09:30:00Z',
}

export const members: Member[] = [
  { id: 1, email: 'aiko.tanaka@example.com', displayName: 'Aiko Tanaka', role: 'admin', updatedAt: ISO('2026-10-08'), deletedAt: null },
  { id: 2, email: 'ben.reyes@example.com', displayName: 'Ben Reyes', role: 'member', updatedAt: ISO('2026-10-07'), deletedAt: null },
  { id: 3, email: 'carla.santos@example.com', displayName: 'Carla Santos', role: 'member', updatedAt: ISO('2026-10-06'), deletedAt: null },
  { id: 4, email: 'diego.mendoza@example.com', displayName: 'Diego Mendoza', role: 'admin', updatedAt: ISO('2026-10-05'), deletedAt: null },
  { id: 5, email: 'emi.sato@example.com', displayName: 'Emi Sato', role: 'member', updatedAt: ISO('2026-10-02'), deletedAt: null },
  { id: 6, email: 'felix.garcia@example.com', displayName: 'Felix Garcia', role: 'member', updatedAt: ISO('2026-09-30'), deletedAt: null },
]

// Soft-deleted members (UC7): what GET /api/members?status=deleted returns.
export const deletedMembers: Member[] = [
  {
    id: 8,
    email: 'hana.kim@example.com',
    displayName: 'Hana Kim',
    role: 'member',
    updatedAt: ISO('2026-10-04'),
    deletedAt: ISO('2026-10-04'),
  },
]
