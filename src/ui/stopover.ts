import type { Game, GameState } from '../engine';

/**
 * The tile where the dice took a player before a card or "Go to Jail" sent them on. The game only
 * keeps where they end up, but the piece should go there first. `before` is the game before the throw.
 */
export function stopover({ data, state }: Game, before: GameState): { playerId: string; tile: number } | null {
  const [roll] = state.rolls;
  if (!roll || state.rollCount - before.rollCount !== state.rolls.length) return null;
  // Doubles never move a piece along the board.
  if (roll[0] === roll[1]) return null;
  const playerId = before.currentPlayerId;
  const from = before.players.find((player) => player.id === playerId);
  const to = state.players.find((player) => player.id === playerId);
  if (!from || !to) return null;
  const { tiles } = data.board;
  const tile = (from.position + roll[0] + roll[1]) % tiles.length;
  const { type } = tiles[tile]!;
  // Without a card the player did not get here: they stayed in jail.
  const sentOn = type === 'goToJail' || (type === 'card' && state.lastCardId !== null);
  return sentOn && tile !== to.position ? { playerId, tile } : null;
}
