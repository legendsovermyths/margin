import { defineProject } from 'vitest/config';

// Pure logic only (board geometry, touch state machine, animation plan); the UI runs on the simulator.
export default defineProject({
  test: { name: 'mobile', include: ['src/**/*.test.ts'], environment: 'node', globals: true },
});
