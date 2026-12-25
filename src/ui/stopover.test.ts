import { describe, expect, it } from 'vitest';
import type { Game } from '../engine';
import { newGame, positionOf, roll, withState } from '../engine/testHelpers';
import { stopover } from './stopover';

/** Anna throws the dice from a tile, with this card on top of the Chance cards. */
function throwFrom(from: string, dice: [number, number], card = 'ch-dividend', doublesBefore = 0): { before: Game; after: Game } {
  const before = withState(newGame(), (state) => {
    state.players[0]!.position = positionOf(from);
    state.doublesInARow = doublesBefore;
    state.decks.chance = [card, ...state.decks.chance.filter((id) => id !== card)];
  });
  return { before, after: roll(before, dice) };
}
const stopOf = ({ before, after }: ReturnType<typeof throwFrom>) => stopover(after, before.state);

describe('where a piece goes first', () => {
  it('is the card tile when the card sends the player on', () => {
    const chance = { playerId: 'anna', tile: positionOf('chance-1') };
    expect(stopOf(throwFrom('go', [3, 4], 'ch-back'))).toEqual(chance);
    expect(stopOf(throwFrom('go', [3, 4], 'ch-jail'))).toEqual(chance);
    expect(stopOf(throwFrom('go', [3, 4], 'ch-utility'))).toEqual(chance);
  });

  it('is the card tile even when the card sends the player back to where they were', () => {
    const { before, after } = throwFrom('income-tax', [1, 2], 'ch-back');
    expect(after.state.players[0]!.position).toBe(before.state.players[0]!.position);
    expect(stopOf({ before, after })).toEqual({ playerId: 'anna', tile: positionOf('chance-1') });
  });

  it('is the corner that sends players to jail', () => {
    expect(stopOf(throwFrom('south-station', [2, 3]))).toEqual({ playerId: 'anna', tile: positionOf('go-to-jail') });
  });

  it('is nothing when the player stays where the dice took them', () => {
    expect(stopOf(throwFrom('go', [3, 4], 'ch-dividend'))).toBeNull();
    expect(stopOf(throwFrom('go', [2, 4]))).toBeNull();
  });

  it('is nothing for three doubles in a row, which go straight to jail', () => {
    const { before, after } = throwFrom('vilnius', [2, 2], 'ch-back', 2);
    expect(after.state.players[0]!.inJail).toBe(true);
    expect(stopOf({ before, after })).toBeNull();
  });

  it('is nothing for doubles, which do not move the piece', () => {
    // Two steps further is "Go to Jail".
    const { before, after } = throwFrom('water-works', [1, 1]);
    expect(after.state.players[0]).toMatchObject({ inJail: false, position: positionOf('water-works') });
    expect(stopOf({ before, after })).toBeNull();
  });

  it('is nothing without a new throw', () => {
    const { after } = throwFrom('go', [3, 4], 'ch-back');
    expect(stopover(after, after.state)).toBeNull();
  });
});
