import { useCallback, useState } from 'react';
import { gameData } from '../data';
import {
  applyAction, createGame, RuleError, upgradeState, type Action, type Game, type GameState, type Settings,
} from '../engine';
import type { SetupPlayer } from './HotseatSetup';
import type { Session } from './session';

const SAVE_KEY = 'euro-monopoly.hotseat';

function loadSaved(): Game | null {
  try {
    const saved = localStorage.getItem(SAVE_KEY);
    return saved ? { data: gameData, state: upgradeState(JSON.parse(saved) as GameState) } : null;
  } catch {
    return null;
  }
}

function save(game: Game | null): void {
  try {
    if (game) localStorage.setItem(SAVE_KEY, JSON.stringify(game.state));
    else localStorage.removeItem(SAVE_KEY);
  } catch {
    // Private windows can block storage. The game still works, it just is not kept after a refresh.
  }
}

/** A game where everyone shares one screen. It is saved in the browser, so a refresh does not lose it. */
export function useLocalGame() {
  const [game, setGame] = useState<Game | null>(loadSaved);
  const [error, setError] = useState<string | null>(null);

  const update = useCallback((next: Game | null) => {
    save(next);
    setGame(next);
    setError(null);
  }, []);

  const start = (setup: SetupPlayer[], settings: Settings) => {
    const players = setup.map((player, index) => ({ ...player, id: `p${index + 1}` }));
    update(createGame(gameData, { players, settings, seed: crypto.getRandomValues(new Int32Array(1))[0]!, now: Date.now() }));
  };

  const session: Session | null = game && {
    game,
    meId: null,
    error,
    clearError: () => setError(null),
    leave: () => update(null),
    offlineIds: new Set(),
    reconnecting: false,
    roomCode: null,
    clockOffset: 0,
    playAgain: () => update(null),
    removePlayer: null,
    send: async (playerId, move) => {
      try {
        update(applyAction(game, { ...move, playerId } as Action, Date.now()));
        return true;
      } catch (problem) {
        if (!(problem instanceof RuleError)) throw problem;
        setError(problem.message);
        return false;
      }
    },
  };
  return { session, start };
}
