import { describe, expect, it, vi } from 'vitest'
import { createMember } from './createMember.ts'

const created = {
  id: 9,
  email: 'jc@example.com',
  displayName: 'JC',
  role: 'admin',
  updatedAt: '2026-10-12T00:00:00Z',
  deletedAt: null,
}
const input = { displayName: 'JC', email: 'jc@example.com', role: 'admin', password: 'a-long-enough-password' } as const

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// POST /api/members ("Add user"). Every status the contract lists must be its own result.
describe('createMember', () => {
  it('sends a POST with the four fields, the JSON header and the CSRF token', async () => {
    reply(201, created)
    await createMember(input, 'csrf-aiko')
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/members')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf-aiko' })
    expect(JSON.parse(init?.body as string)).toEqual(input)
  })

  it('returns the new member on a 201', async () => {
    reply(201, created)
    expect(await createMember(input, 't')).toEqual({ kind: 'ok', member: created })
  })

  it.each([
    [401, { kind: 'unauthenticated' }],
    [403, { kind: 'forbidden' }],
    [409, { kind: 'conflict' }],
    [500, { kind: 'failed' }],
    [200, { kind: 'failed' }], // not the 201 the contract promises
  ])('a %i is %j', async (status, expected) => {
    reply(status, { message: 'server text that must not leak' })
    expect(await createMember(input, 't')).toEqual(expected)
  })

  it('a 400 keeps the message and the field it names, including the password', async () => {
    reply(400, { message: 'Password must be 12 to 72 characters.', field: 'password' })
    expect(await createMember(input, 't')).toEqual({
      kind: 'invalid',
      message: 'Password must be 12 to 72 characters.',
      field: 'password',
    })
  })

  it('a 400 naming an unknown field drops the field', async () => {
    reply(400, { message: 'Nope', field: 'password_hash' })
    expect(await createMember(input, 't')).toEqual({ kind: 'invalid', message: 'Nope' })
  })

  it('a reply that is not a member, or a network failure, is failed', async () => {
    reply(201, { id: 'x' })
    expect(await createMember(input, 't')).toEqual({ kind: 'failed' })
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    expect(await createMember(input, 't')).toEqual({ kind: 'failed' })
  })
})
