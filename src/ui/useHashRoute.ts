import { useCallback, useEffect, useState } from 'react';

export type AppRoute = '/' | '/workbench' | '/how-it-works';

export function parseHashRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '') || '/';
  if (cleaned === '/workbench') return '/workbench';
  if (cleaned === '/how-it-works') return '/how-it-works';
  return '/';
}

export function useHashRoute(): {
  route: AppRoute;
  navigate: (target: AppRoute) => void;
} {
  const [route, setRoute] = useState<AppRoute>(() => {
    if (typeof window === 'undefined') return '/';
    return parseHashRoute(window.location.hash);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.location.hash) {
      window.history.replaceState(null, '', '#/');
    }

    function onHashChange() {
      const next = parseHashRoute(window.location.hash);
      setRoute(next);
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((target: AppRoute) => {
    if (typeof window === 'undefined') return;
    const nextHash = `#${target}`;
    if (window.location.hash === nextHash) {
      setRoute(target);
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      return;
    }
    window.location.hash = nextHash;
  }, []);

  return { route, navigate };
}
