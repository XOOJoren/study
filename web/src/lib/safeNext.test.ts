import { describe, expect, it } from 'vitest'
import { AFTER_LOGIN, safeNext } from './safeNext.ts'

// Memo Appendix A, URL test U5 and "URL rule 3".
describe('safeNext', () => {
  it.each([
    ['/profile', '/profile'],
    ['/members', '/members'],
    ['/members/2/edit', '/members/2/edit'],
  ])('accepts the known screen %s', (next, want) => {
    expect(safeNext(next)).toBe(want)
  })

  it.each([
    ['https://evil.example'],
    ['http://evil.example/profile'],
    ['//evil.example'],
    ['/\\evil.example'],
    ['javascript:alert(1)'],
    ['/%2F%2Fevil.example'],
    ['/profile?x=1'],
    ['/profile#top'],
    ['/members/abc/edit'],
    ['/members/2/edit/'],
    ['/admin'],
    ['/login'],
    ['profile'],
    ['/ profile'],
    [''],
  ])('ignores %j and falls back to the default', (next) => {
    expect(safeNext(next)).toBe(AFTER_LOGIN)
  })

  it('falls back to the default when there is no next', () => {
    expect(safeNext(null)).toBe(AFTER_LOGIN)
    expect(safeNext(undefined)).toBe(AFTER_LOGIN)
  })
})
