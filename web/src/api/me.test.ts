import { describe, expect, it, vi } from 'vitest'
import { getMe, parseMe } from './me.ts'

const validMe = {
  id: 2,
  email: 'ben.reyes@example.com',
  displayName: 'Ben Reyes',
  role: 'member',
  createdAt: '2026-10-07T01:00:00Z',
  csrfToken: 'token-abc',
  sessionExpiresAt: '2026-10-09T18:30:00Z',
}

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// GET /api/me is how the whole app learns who is signed in (memo UC3), so every way it
// can go wrong must end in a small result the guards know how to handle.
describe('getMe', () => {
  it('returns the user on a 200 with the expected shape', async () => {
    reply(200, validMe)
    expect(await getMe()).toEqual({ kind: 'ok', me: validMe })
  })

  it('calls /api/me with a relative URL, so it stays on the page origin', async () => {
    reply(200, validMe)
    await getMe()
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/me')
  })

  it('maps 401 to unauthenticated', async () => {
    reply(401)
    expect(await getMe()).toEqual({ kind: 'unauthenticated' })
  })

  it.each([[403], [404], [500], [503]])('maps a %i to failed, not to unauthenticated', async (status) => {
    reply(status)
    expect(await getMe()).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await getMe()).toEqual({ kind: 'failed' })
  })

  it('maps a 200 that is not JSON to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<html>oops</html>', { status: 200 }))))
    expect(await getMe()).toEqual({ kind: 'failed' })
  })

  it.each([
    ['a missing field', { ...validMe, csrfToken: undefined }],
    ['a role that does not exist', { ...validMe, role: 'owner' }],
    ['an id that is a string', { ...validMe, id: '2' }],
    ['null', null],
    ['an array', [validMe]],
  ])('maps a 200 with %s to failed', async (_name, body) => {
    reply(200, body)
    expect(await getMe()).toEqual({ kind: 'failed' })
  })
})

describe('parseMe', () => {
  it('drops fields the app does not know about', () => {
    expect(parseMe({ ...validMe, passwordHash: '$2b$secret' })).toEqual(validMe)
  })
})
