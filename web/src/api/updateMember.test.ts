import { describe, expect, it, vi } from 'vitest'
import { updateMember } from './updateMember.ts'

const saved = {
  id: 2,
  email: 'ben@example.com',
  displayName: 'Ben R.',
  role: 'member',
  updatedAt: '2026-10-09T00:00:00Z',
  deletedAt: null,
}

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// PATCH /api/members/{id} (UC5, UC6). Every status the contract lists must be its own
// result, so the page can say the right thing and never has to look at a status code.
describe('updateMember', () => {
  it('sends a PATCH with only the given fields, the JSON header and the CSRF token', async () => {
    reply(200, saved)
    await updateMember(2, { displayName: 'Ben R.' }, 'csrf-aiko')
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/members/2')
    expect(init?.method).toBe('PATCH')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf-aiko' })
    expect(init?.body).toBe('{"displayName":"Ben R."}')
  })

  it('returns the updated member on a 200', async () => {
    reply(200, saved)
    expect(await updateMember(2, { role: 'member' }, 't')).toEqual({ kind: 'ok', member: saved })
  })

  it.each([
    [401, { kind: 'unauthenticated' }],
    [403, { kind: 'forbidden' }],
    [404, { kind: 'notFound' }],
    [409, { kind: 'conflict' }],
  ])('maps a %i to its own result', async (status, expected) => {
    reply(status, { message: 'whatever the server says' })
    expect(await updateMember(2, { email: 'x@example.com' }, 't')).toEqual(expected)
  })

  it('maps a 400 to invalid with the message and the field the server names', async () => {
    reply(400, { message: 'Enter a valid email address.', field: 'email' })
    expect(await updateMember(2, { email: 'nope' }, 't')).toEqual({
      kind: 'invalid',
      message: 'Enter a valid email address.',
      field: 'email',
    })
  })

  it.each([
    ['a field it does not know', { message: 'Bad.', field: 'password' }],
    ['no field', { message: 'Bad.' }],
  ])('keeps the message but drops %s on a 400', async (_name, body) => {
    reply(400, body)
    expect(await updateMember(2, { email: 'nope' }, 't')).toEqual({ kind: 'invalid', message: 'Bad.' })
  })

  it('uses a plain sentence when a 400 has no usable body', async () => {
    reply(400)
    const result = await updateMember(2, { email: 'nope' }, 't')
    expect(result.kind === 'invalid' && result.message).toMatch(/not accepted/)
    expect(result.kind === 'invalid' && result.field).toBeUndefined()
  })

  it.each([[500], [502], [418]])('maps a %i to failed', async (status) => {
    reply(status, { message: 'internal detail' })
    expect(await updateMember(2, { email: 'x@example.com' }, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a 200 that is not a member to failed', async () => {
    reply(200, { id: 2 })
    expect(await updateMember(2, { email: 'x@example.com' }, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await updateMember(2, { email: 'x@example.com' }, 't')).toEqual({ kind: 'failed' })
  })
})
