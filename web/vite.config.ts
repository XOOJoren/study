import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { mockApi } from './mock/mock-api.ts'

// https://vite.dev/config/ and https://vitest.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Only `npm run dev:mock` (vite --mode mock): a pretend /api/login, /api/me and
    // /api/members for looking at the signed-in screens. Not in `npm run dev`, a build or
    // the tests.
    ...(mode === 'mock' ? [mockApi()] : []),
  ],
  server: {
    // The Go API listens on :8080. Proxying /api keeps the browser on one
    // origin in development too, so no CORS is needed (design memo, section 5).
    // The end-to-end tests start their own API on another port and set API_PROXY_TARGET.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8080' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // e2e/ holds the Playwright scenarios (npm run e2e); Vitest must not try to run them.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
}))
