import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, vi } from 'vitest';

// Animations finish at once in tests, so what a test sees does not depend on frames jsdom never draws.
MotionGlobalConfig.skipAnimations = true;

// jsdom has no canvas: the fireworks are drawn by canvas-confetti, so tests get a stand-in.
vi.mock('canvas-confetti', () => {
  const confetti = Object.assign(vi.fn(() => Promise.resolve()), { reset: vi.fn(), create: vi.fn() });
  return { default: confetti };
});

afterEach(() => {
  cleanup();
  // The app saves replies on the device for offline use: one test's copy must not open the next.
  localStorage.clear();
  vi.restoreAllMocks();
});
