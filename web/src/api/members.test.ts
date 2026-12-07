import { describe, expect, it, vi } from 'vitest'
import { getMembers, parseMember } from './members.ts'

const member = (id: number, role: 'member' | 'admin' = 'member') => ({
  id,
  email: `user${id}@example.com`,
  displayName: `User ${id}`,
  role,
  updatedAt: '2026-10-08T00:00:00Z',
  deletedAt: null,
})

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// GET /api/members is Admin only (memo UC4). 401 and 403 must stay different results,
// because the page sends one to the login screen and shows "Not allowed" for the other.
describe('getMembers', () => {
  it('returns the members on a 200', async () => {
    reply(200, [member(1, 'admin'), member(2)])
    expect(await getMembers()).toEqual({ kind: 'ok', members: [member(1, 'admin'), member(2)] })
  })

  it('accepts an empty list', async () => {
    reply(200, [])
    expect(await getMembers()).toEqual({ kind: 'ok', members: [] })
  })

  it('calls /api/members with a relative URL', async () => {
    reply(200, [])
    await getMembers()
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/members')
  })

  it('maps 401 to unauthenticated and 403 to forbidden', async () => {
    reply(401)
    expect(await getMembers()).toEqual({ kind: 'unauthenticated' })
    reply(403)
    expect(await getMembers()).toEqual({ kind: 'forbidden' })
  })

  it.each([[404], [500], [503]])('maps a %i to failed', async (status) => {
    reply(status)
    expect(await getMembers()).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await getMembers()).toEqual({ kind: 'failed' })
  })

  it.each([
    ['an object instead of a list', { members: [] }],
    ['a row with a missing field', [member(1), { ...member(2), email: undefined }]],
    ['a row with an unknown role', [member(1), { ...member(2), role: 'owner' }]],
    ['a row that is not an object', [member(1), 'oops']],
  ])('maps %s to failed, never to a partial list', async (_name, body) => {
    reply(200, body)
    expect(await getMembers()).toEqual({ kind: 'failed' })
  })

  it('asks for the active members by default and for the deleted ones with status=deleted (UC7)', async () => {
    reply(200, [])
    await getMembers(undefined, { status: 'active' })
    await getMembers(undefined, { status: 'deleted' })
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(['/api/members', '/api/members?status=deleted'])
  })

  it('returns deleted members with their deletedAt time', async () => {
    const gone = { ...member(4), deletedAt: '2026-10-09T01:00:00Z' }
    reply(200, [gone])
    expect(await getMembers(undefined, { status: 'deleted' })).toEqual({ kind: 'ok', members: [gone] })
  })

  it('maps 401 and 403 of the deleted list the same way (Admin only like the list)', async () => {
    reply(403)
    expect(await getMembers(undefined, { status: 'deleted' })).toEqual({ kind: 'forbidden' })
    reply(401)
    expect(await getMembers(undefined, { status: 'deleted' })).toEqual({ kind: 'unauthenticated' })
  })

  it.each([
    ['a row without deletedAt', Object.fromEntries(Object.entries(member(2)).filter(([key]) => key !== 'deletedAt'))],
    ['a deletedAt that is a number', { ...member(2), deletedAt: 5 }],
    ['a deletedAt that is a boolean', { ...member(2), deletedAt: false }],
  ])('maps %s to failed', async (_name, row) => {
    reply(200, [row])
    expect(await getMembers()).toEqual({ kind: 'failed' })
  })

  it('keeps names that contain HTML exactly as text', async () => {
    const hostile = { ...member(3), displayName: '<img src=x onerror=alert(1)>' }
    reply(200, [hostile])
    const result = await getMembers()
    expect(result.kind === 'ok' && result.members[0].displayName).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('parseMember', () => {
  it('accepts deletedAt as null or as a string and rejects anything else', () => {
    expect(parseMember(member(1))?.deletedAt).toBeNull()
    expect(parseMember({ ...member(1), deletedAt: '2026-10-09T01:00:00Z' })?.deletedAt).toBe('2026-10-09T01:00:00Z')
    expect(parseMember({ ...member(1), deletedAt: undefined })).toBeNull()
    expect(parseMember({ ...member(1), deletedAt: 0 })).toBeNull()
    expect(parseMember({ ...member(1), deletedAt: {} })).toBeNull()
  })
})
