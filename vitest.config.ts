import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      clean: false,
      include: ['src/**/*.{ts,tsx}', 'server/**/*.ts'],
      reporter: ['text', 'json-summary', 'html'],
    },
  },
})
