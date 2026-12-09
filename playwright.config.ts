import { defineConfig, devices } from '@playwright/test'

// Own port, so the tests never collide with `npm run dev` (4200 / 3000).
const PORT = Number(process.env.E2E_PORT ?? 4319)

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Serves the production build: run `npm run build` first (npm run test:e2e does).
    command: 'npx tsx e2e/server.ts',
    port: PORT,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT) },
  },
})
