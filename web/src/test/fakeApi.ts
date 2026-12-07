import { vi } from 'vitest'

type Reply = { status: number; body?: unknown }

// A request the app sent, as a test wants to look at it.
export type SentRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body: unknown // the parsed JSON body, or undefined when there was none
}

// What the fake API answers for each URL. A function is called on every request, so a
// test can answer differently the second time (for example after "Try again"), and it
// may return a promise to hold the answer back and look at the loading state. It is given
// the request, so a fake can also change its own data (a delete, a restore).
// The key is the URL (any method) or "METHOD URL" for one method, such as
// "PATCH /api/members/2"; the method form wins when both exist.
export type Routes = Record<string, Reply | ((request: SentRequest) => Reply | Promise<Reply>)>

function readHeaders(init?: RequestInit): Record<string, string> {
  return Object.fromEntries(new Headers(init?.headers).entries())
}

// Replaces the browser's fetch with a fake of the Go API and records every URL asked for.
// A URL with no route answers 404, like the real server does for an endpoint it does not have.
// `calls` is every URL in order; `requests` is the same with method, headers and body.
export function fakeApi(routes: Routes) {
  const calls: string[] = []
  const requests: SentRequest[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const method = (init?.method ?? 'GET').toUpperCase()
    const sent: SentRequest = {
      method,
      url,
      headers: readHeaders(init),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(url)
    requests.push(sent)
    const route = routes[`${method} ${url}`] ?? routes[url]
    const reply: Reply = route === undefined ? { status: 404 } : typeof route === 'function' ? await route(sent) : route
    const body = reply.body === undefined ? null : JSON.stringify(reply.body)
    return new Response(body, { status: reply.status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, requests, fetchMock }
}

// A gate for a held-back answer: `wait` is what the route returns, `open` releases it.
export function gate<T>(value: T) {
  let open: () => void = () => {}
  const wait = new Promise<T>((resolve) => {
    open = () => resolve(value)
  })
  return { wait, open }
}
