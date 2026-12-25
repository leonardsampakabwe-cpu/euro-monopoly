import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Show, View } from './show';

export const ShowContext = createContext<Show | null>(null);

export function useDirector(): Show {
  const show = useContext(ShowContext);
  if (!show) throw new Error('This belongs inside the tour.');
  return show;
}

/** One part of what is on the screen. Only draws again when that part changes. */
export function useView<T>(pick: (view: View) => T): T {
  const show = useDirector();
  return useSyncExternalStore(show.subscribe, () => pick(show.view));
}
