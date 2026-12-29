import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    // Keep the DOM suites from saturating CPU when coverage is enabled.
    maxWorkers: 4,
    coverage: {
      provider: 'v8',
      clean: false,
      include: ['src/**/*.{ts,tsx}', 'server/**/*.ts'],
      reporter: ['text', 'json-summary', 'html'],
    },
  },
})
