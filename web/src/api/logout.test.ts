import { describe, expect, it, vi } from 'vitest'
import { logout } from './logout.ts'

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// POST /api/logout (UC2, S5): sign out.
describe('logout', () => {
  it('sends a POST with the CSRF token and no body', async () => {
    reply(204)
    expect(await logout('csrf-ben')).toEqual({ kind: 'ok' })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/logout')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'X-CSRF-Token': 'csrf-ben' })
    expect(init?.body).toBeUndefined()
  })

  it.each([
    [401, { kind: 'unauthenticated' }],
    [403, { kind: 'forbidden' }],
  ])('maps a %i to its own result', async (status, expected) => {
    reply(status, { message: 'x' })
    expect(await logout('t')).toEqual(expected)
  })

  it.each([[200], [400], [500], [503]])('maps a %i to failed (only 204 is success)', async (status) => {
    reply(status)
    expect(await logout('t')).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await logout('t')).toEqual({ kind: 'failed' })
  })
})
