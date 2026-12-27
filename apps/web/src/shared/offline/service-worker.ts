/**
 * Registers public/sw.js, which keeps the app itself so it opens with no network (phase 8). Production only:
 * in development a cached app would hide every change. A browser without service workers simply goes without.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => console.warn('Service worker not registered', error));
  });
}
