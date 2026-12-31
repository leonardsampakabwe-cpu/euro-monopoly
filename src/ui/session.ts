import { useState } from 'react';
import { applyAction, playerToAct, RuleError, type Action, type Game } from '../engine';

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Move = Without<Action, 'playerId'>;

/** What the game screen needs, whether the game runs on this computer or on the server. */
export interface Session {
  game: Game;
  /** Sends a move. Resolves to true if it was allowed. */
  send: (playerId: string, move: Move) => Promise<boolean>;
  /** The player using this screen, or null when everyone shares it. */
  meId: string | null;
  /** Why the last move was refused. */
  error: string | null;
  clearError: () => void;
  leave: () => void;
  /** Players who have lost their connection. */
  offlineIds: ReadonlySet<string>;
  /** True while this screen itself is trying to reconnect. */
  reconnecting: boolean;
  roomCode: string | null;
  /** Add this to the clock of this computer to get the clock the game runs on, in milliseconds. */
  clockOffset: number;
  /** Starts over after the game has ended. Null for online players who are not the host. */
  playAgain: (() => void) | null;
  /** Takes an offline player out of the game. Only the online host has this. */
  removePlayer: ((playerId: string) => void) | null;
}

/** Whose side of the table the screen shows: you online, or whoever has to act on a shared screen. */
export function viewerOf(session: Session): string {
  return session.meId ?? playerToAct(session.game.state).id;
}

/** Who has to act now, seen from this screen. Everyone answers an invite of the Bank at the same time, so there you come first. */
export function actorOf({ game: { state }, meId }: Session): string {
  if (meId !== null && state.phase.type === 'auctionInvite' && state.phase.waiting.includes(meId)) return meId;
  return playerToAct(state).id;
}

/**
 * For what nobody has to wait for. On a shared screen everyone can do it, so there the player can be
 * chosen, starting with the one who has to act.
 */
export function useActor(session: Session): [playerId: string, choose: (playerId: string) => void] {
  const viewerId = viewerOf(session);
  const [chosen, setChosen] = useState({ viewerId, playerId: viewerId });
  return [chosen.viewerId === viewerId ? chosen.playerId : viewerId, (playerId) => setChosen({ viewerId, playerId })];
}

export function canControl(session: Session, playerId: string): boolean {
  return session.meId === null || session.meId === playerId;
}

/** Whether this screen can add a building here for the owner right now. Nobody has to wait for their turn. */
export function canUpgrade(session: Session, ownerId: string, tileId: string): boolean {
  return canControl(session, ownerId) && whyNot(session.game, ownerId, { type: 'build', tileId, levels: 1 }) === null;
}

/** Tries a move without playing it. Returns why it is not allowed, or null. Not for moves that roll dice or draw cards. */
export function whyNot(game: Game, playerId: string, move: Move): string | null {
  try {
    applyAction(game, { ...move, playerId } as Action, 0);
    return null;
  } catch (error) {
    if (error instanceof RuleError) return error.message;
    throw error;
  }
}
