import { defineConfig } from 'vitest/config';

// Testy symulacji liczą pełne biegi; wolniejszy runner CI nie może ich przerywać limitem czasu.
export default defineConfig({ test: { testTimeout: 30000 } });
