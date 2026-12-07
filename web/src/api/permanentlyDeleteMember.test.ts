import { describe, expect, it, vi } from 'vitest'
import { permanentlyDeleteMember } from './permanentlyDeleteMember.ts'

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// DELETE /api/members/{id}/permanent (UC9): remove a deleted member for good.
describe('permanentlyDeleteMember', () => {
  it('sends a DELETE to the permanent route with the CSRF token and no body', async () => {
    reply(204)
    expect(await permanentlyDeleteMember(8, 'csrf-aiko')).toEqual({ kind: 'ok' })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/members/8/permanent')
    expect(init?.method).toBe('DELETE')
    expect(init?.headers).toEqual({ 'X-CSRF-Token': 'csrf-aiko' })
    expect(init?.body).toBeUndefined()
  })

  it.each([
    [401, { kind: 'unauthenticated' }],
    [403, { kind: 'forbidden' }],
    [404, { kind: 'notFound' }],
  ])('maps a %i to its own result', async (status, expected) => {
    reply(status)
    expect(await permanentlyDeleteMember(8, 't')).toEqual(expected)
  })

  it('maps a 400 to invalid with the safe message', async () => {
    reply(400, { message: 'The member id must be a positive number.' })
    expect(await permanentlyDeleteMember(8, 't')).toEqual({ kind: 'invalid', message: 'The member id must be a positive number.' })
  })

  it.each([[200], [500], [503]])('maps a %i to failed (only 204 is success)', async (status) => {
    reply(status)
    expect(await permanentlyDeleteMember(8, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await permanentlyDeleteMember(8, 't')).toEqual({ kind: 'failed' })
  })
})
