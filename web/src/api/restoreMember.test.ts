import { describe, expect, it, vi } from 'vitest'
import { restoreMember } from './restoreMember.ts'

const restored = {
  id: 2,
  email: 'ben.reyes@example.com',
  displayName: 'Ben Reyes',
  role: 'member',
  updatedAt: '2026-10-09T00:00:00Z',
  deletedAt: null,
}

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }))),
  )

// POST /api/members/{id}/restore (UC8).
describe('restoreMember', () => {
  it('sends a POST to the restore URL with the CSRF token and returns the restored member', async () => {
    reply(200, restored)
    expect(await restoreMember(2, 'csrf-aiko')).toEqual({ kind: 'ok', member: restored })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('/api/members/2/restore')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'X-CSRF-Token': 'csrf-aiko' })
  })

  it.each([
    [401, { kind: 'unauthenticated' }],
    [403, { kind: 'forbidden' }],
    [404, { kind: 'notFound' }],
    [409, { kind: 'conflict' }],
  ])('maps a %i to its own result', async (status, expected) => {
    reply(status)
    expect(await restoreMember(2, 't')).toEqual(expected)
  })

  it('maps a 400 to invalid with the safe message', async () => {
    reply(400, { message: 'That member id is not valid.' })
    expect(await restoreMember(2, 't')).toEqual({ kind: 'invalid', message: 'That member id is not valid.' })
  })

  it.each([[204], [500]])('maps a %i to failed', async (status) => {
    reply(status)
    expect(await restoreMember(2, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a 200 that is not a member to failed', async () => {
    reply(200, { ok: true })
    expect(await restoreMember(2, 't')).toEqual({ kind: 'failed' })
  })

  it('maps a network error to failed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await restoreMember(2, 't')).toEqual({ kind: 'failed' })
  })
})
