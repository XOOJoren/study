import { describe, expect, it, vi } from 'vitest'
import { deleteMember } from './deleteMember.ts'

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// DELETE /api/members/{id} (UC7): a soft delete.
describe('deleteMember', () => {
  it('sends a DELETE with the CSRF token and no body', async () => {
    reply(204)
    expect(await deleteMember(2, 'csrf-aiko')).toEqual({ kind: 'ok' })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/members/2')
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
    expect(await deleteMember(2, 't')).toEqual(expected)
  })

  it('maps a 400 to invalid with the safe message', async () => {
    reply(400, { message: 'That member id is not valid.' })
    expect(await deleteMember(2, 't')).toEqual({ kind: 'invalid', message: 'That member id is not valid.' })
  })

  it.each([[200], [500], [503]])('maps a %i to failed (only 204 is success)', async (status) => {
    reply(status)
    expect(await deleteMember(2, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await deleteMember(2, 't')).toEqual({ kind: 'failed' })
  })
})
