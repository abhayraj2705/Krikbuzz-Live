import confetti from 'canvas-confetti';

/**
 * Confetti and fireworks, drawn by canvas-confetti on its own full-window canvas above the page.
 * Every call skips itself for fans who ask for reduced motion, and none of it can be clicked.
 */

/** Where an element's centre sits, as canvas-confetti's 0 to 1 origin. */
export function originOf(element: Element | null): { x: number; y: number } {
  if (!element || typeof window === 'undefined') return { x: 0.5, y: 0.3 };
  const r = element.getBoundingClientRect();
  return { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight };
}

/** The board's own colours: chalk, boundary gold, ball red. */
const COLOURS = ['#f3f1e7', '#c99700', '#b3261e'];

/** A burst for a six, thrown up from the scoreboard. */
export function sixBurst(origin: { x: number; y: number }): void {
  void confetti({ origin, colors: COLOURS, particleCount: 120, spread: 80, startVelocity: 48, ticks: 200, disableForReducedMotion: true, zIndex: 60 });
}

/**
 * Fireworks for a win: shells bursting at random points across the top of the screen until `durationMs` passes.
 * Returns a function that stops them early.
 */
export function fireworks(durationMs: number, random: () => number = Math.random): () => void {
  const end = Date.now() + durationMs;
  const shell = () => {
    const origin = { x: 0.1 + random() * 0.8, y: 0.1 + random() * 0.35 };
    void confetti({
      origin,
      colors: COLOURS,
      particleCount: 70,
      spread: 360,
      startVelocity: 28,
      gravity: 0.7,
      decay: 0.92,
      ticks: 90,
      scalar: 0.9,
      disableForReducedMotion: true,
      zIndex: 60,
    });
  };
  shell();
  const timer = setInterval(() => {
    if (Date.now() > end) {
      clearInterval(timer);
      return;
    }
    shell();
    if (random() < 0.5) shell(); // now and then two at once, like a finale
  }, 380);
  return () => clearInterval(timer);
}
