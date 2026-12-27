import { useSyncExternalStore } from 'react';

/** Three pages only, so a router library would be more than this needs: the path, and pushState to change it. */
const EVENT = 'krikbuzz:navigate';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** The address of a match's page. */
export const matchPath = (matchId: string) => `/match/${matchId}`;

/** The current path, kept up to date on links, back and forward. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

/** Goes to a page of the app without reloading it. */
export function navigate(path: string) {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  window.dispatchEvent(new Event(EVENT));
  window.scrollTo(0, 0);
}
