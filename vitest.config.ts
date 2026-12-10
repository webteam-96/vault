import { defineConfig } from 'vitest/config'

// Key derivation is deliberately slow (600,000 rounds), so tests that create keys need room.
export default defineConfig({ test: { testTimeout: 60_000 } })
