import { sharePrice } from './queries';
import type { GameState } from './types';

const MAX_LOG = 200;

/** Adds a line to the history. With a change, the line also says how far that change moved the share price. */
export function record(state: GameState, playerId: string | null, text: string, change?: () => void): void {
  const before = sharePrice(state);
  change?.();
  const moved = sharePrice(state) - before;
  // Less than a cent does not show in the price.
  state.log.push({ id: state.nextId++, round: state.round, playerId, text, priceChange: Math.abs(moved) < 0.005 ? 0 : moved });
  if (state.log.length > MAX_LOG) state.log.shift();
}
