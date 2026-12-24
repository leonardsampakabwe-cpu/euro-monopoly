import { useSyncExternalStore } from 'react';

const KEY = 'euro-monopoly.animations';
const systemReduces = matchMedia('(prefers-reduced-motion: reduce)');

function readChoice(): 'on' | 'off' | null {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'on' || saved === 'off' ? saved : null;
  } catch {
    return null;
  }
}
let choice = readChoice();
const listeners = new Set<() => void>();

/** Follows the "reduce motion" setting of the computer, unless the player chose for this game. */
export const animationsOn = () => (choice ? choice === 'on' : !systemReduces.matches);

/** index.css switches off all animations without this attribute. */
function show(): void {
  document.documentElement.toggleAttribute('data-animations', animationsOn());
  for (const listener of listeners) listener();
}
systemReduces.addEventListener('change', show);
show();

export function setAnimations(on: boolean): void {
  choice = on ? 'on' : 'off';
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
  show();
}

export function useAnimationsOn(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, animationsOn);
}
