import { useEffect, useRef, useState } from 'react';
import { applyAction, playerById, type Action, type Game } from '../engine';
import type { Roll } from './Dice';
import { useAnimationsOn } from './motion';
import { whyNot, type Move, type Session } from './session';

/** The animation in index.css (1.19 s), plus a moment to read the dice. */
const ROLL_TIME = 1500;

/** Moves that nobody has to wait for. */
const ANY_TIME = new Set<Move['type']>(['build', 'buyShares', 'sellShares', 'borrow', 'repayBank', 'repayPlayer']);

export interface DiceView {
  roll: Roll;
  rollNumber: number;
  rolling: boolean;
}

/**
 * The game already knows the result when the dice are thrown. This keeps the screen as it was until
 * the dice have landed, so rent or a card does not give the result away. Other moves wait during that time.
 */
export function useDiceRoll(live: Session): { session: Session; dice: DiceView | null; rollingCard: string | null } {
  const [settled, setSettled] = useState<Game>(live.game);
  const [landed, setLanded] = useState(live.game.state.rollCount);
  const latest = useRef(live.game);
  const { state } = live.game;
  const animate = useAnimationsOn();
  const rolling = animate && state.rollCount > landed;

  useEffect(() => {
    latest.current = live.game;
    if (!rolling) {
      setSettled(live.game);
      setLanded(live.game.state.rollCount);
    }
  }, [live.game, rolling]);

  // Only the throws of the latest move are known, so after a lost connection older ones are skipped.
  const waiting = rolling ? Math.min(state.rollCount - landed, state.rolls.length) : 0;
  const rollNumber = state.rollCount - Math.max(0, waiting - 1);
  useEffect(() => {
    if (!rolling) return;
    const timer = setTimeout(() => {
      // Together with the last throw, so the old game never flashes back.
      if (rollNumber === latest.current.state.rollCount) setSettled(latest.current);
      setLanded(rollNumber);
    }, ROLL_TIME);
    return () => clearTimeout(timer);
  }, [rolling, rollNumber]);

  // Building, shares and loans have nothing to do with the dice, so they do not wait. They also go into the
  // game on the screen, so you see them at once. Unless the dice have landed in the meantime.
  const sendWhileRolling = async (playerId: string, move: Move) => {
    if (!ANY_TIME.has(move.type) || !(await live.send(playerId, move))) return false;
    setSettled((game) => (game === settled && whyNot(game, playerId, move) === null ? applyAction(game, { ...move, playerId } as Action, 0) : game));
    return true;
  };

  if (rolling) {
    const isSecond = waiting < state.rolls.length;
    return {
      session: { ...live, game: settled, send: sendWhileRolling },
      dice: { roll: state.rolls.at(-waiting)!, rollNumber, rolling },
      // A second throw comes from a card, so show which one.
      rollingCard: isSecond ? state.lastCardId : null,
    };
  }
  // At the start of a turn, the dice still belong to the previous player.
  const rolled = !state.mustRoll || state.doublesInARow > 0 || playerById(state, state.currentPlayerId).failedJailRolls > 0;
  const showDice = state.lastRoll && rolled && state.phase.type !== 'gameOver';
  return { session: live, dice: showDice ? { roll: state.lastRoll!, rollNumber: state.rollCount, rolling } : null, rollingCard: null };
}
