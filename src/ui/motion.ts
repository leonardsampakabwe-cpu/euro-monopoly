import { useSyncExternalStore } from 'react';

const KEY = 'euro-monopoly.animations';

function readChoice(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}
/**
 * On until the player turns them off, also when the computer asks for less motion. The rolling dice
 * and moving pieces are part of the game, and the button to turn them off is always in sight.
 */
let animations = readChoice();
const listeners = new Set<() => void>();

/** index.css switches off all animations without this attribute. */
function show(): void {
  document.documentElement.toggleAttribute('data-animations', animations);
  for (const listener of listeners) listener();
}
show();

export function setAnimations(on: boolean): void {
  animations = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
  show();
}

export function useAnimationsOn(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => animations);
}
