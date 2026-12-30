import { describe, expect, it } from 'vitest';
import { gameData } from '../data';
import { createGame, MAX_PLAYERS, PIECES, PLAYER_COLORS, upgradeState, type GameState, type Piece, type PlayerColor } from './index';
import { act, newGame } from './testHelpers';

const start = (pieces: (Piece | null)[], colors: (PlayerColor | null)[] = []) => createGame(gameData, {
  players: pieces.map((piece, index) => ({ id: `p${index}`, name: `P${index}`, piece, color: colors[index] })), seed: 1, now: 0,
});
const piecesOf = (state: GameState) => state.players.map((player) => player.piece);
const colorsOf = (state: GameState) => state.players.map((player) => player.color);

describe('pieces', () => {
  it('keeps the chosen pieces and gives everyone else a free one', () => {
    expect(piecesOf(start([null, 'car', null, 'penguin']).state)).toEqual(['ship', 'car', 'horse', 'penguin']);
  });

  it('refuses the same piece twice, and has one for every player', () => {
    expect(() => start(['rocket', 'rocket'])).toThrow('same piece');
    expect(PIECES.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
  });
});

describe('colors', () => {
  it('keeps the chosen colors and gives everyone else a free one', () => {
    expect(colorsOf(start([null, null, null], [null, 'red', null]).state)).toEqual(['blue', 'red', 'green']);
    // The others keep the usual color of their seat.
    expect(colorsOf(start([null, null, null], ['purple', null, null]).state)).toEqual(['purple', 'blue', 'green']);
  });

  it('refuses the same color twice, and has one for every player', () => {
    expect(() => start([null, null], ['teal', 'teal'])).toThrow('same color');
    expect(PLAYER_COLORS.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
  });
});

describe('roll counter', () => {
  it('goes up with every throw', () => {
    const game = act(newGame(), 'anna', { type: 'rollDice' });
    expect(game.state.rollCount).toBe(game.state.rolls.length);
    expect(game.state.rolls.at(-1)).toEqual(game.state.lastRoll);
  });
});

describe('games saved by an older version', () => {
  it('keep the color of the seat, and what they knew about the share price', () => {
    const { log: _log, ...old } = newGame().state;
    const marketNews = [
      { turnNumber: 1, headline: 'anna bought Riga', priceBefore: 16, priceAfter: 16.3 },
      { turnNumber: 5, headline: 'ben paid Income Tax', priceBefore: 16.3, priceAfter: 17.3 },
    ];
    const players = old.players.map(({ color: _color, ...player }) => player);
    const state = upgradeState({ ...old, round: 2, players, marketNews } as unknown as GameState);
    expect(colorsOf(state)).toEqual(['red', 'blue', 'green']);
    expect(state.log).toMatchObject([
      { round: 1, playerId: 'anna', text: 'anna bought Riga' }, { round: 2, playerId: 'ben', text: 'ben paid Income Tax', priceChange: 1 },
    ]);
    expect(state).not.toHaveProperty('marketNews');
    const next = act({ data: gameData, state }, 'anna', { type: 'rollDice' }).state.log;
    expect(new Set(next.map((line) => line.id)).size).toBe(next.length);
  });

  it('get different pieces and can go on', () => {
    const old = structuredClone(newGame()) as { state: Partial<Omit<GameState, 'players'>> & { players: Partial<GameState['players'][0]>[] } };
    delete old.state.rollCount;
    delete old.state.rolls;
    for (const player of old.state.players) delete player.piece;
    const state = upgradeState(old.state as unknown as GameState);
    expect(new Set(piecesOf(state)).size).toBe(3);
    expect(act({ data: gameData, state }, 'anna', { type: 'rollDice' }).state.rollCount).toBeGreaterThan(0);
  });

  it('swap pieces that no longer exist', () => {
    const { state } = newGame();
    const old = ['dog', 'train', 'sailboat'];
    const players = state.players.map((player, index) => ({ ...player, piece: old[index] as Piece }));
    expect(piecesOf(upgradeState({ ...state, players }))).toEqual(['penguin', 'horse', 'ship']);
  });

  it('leaves newer games as they are', () => {
    const { state } = act(newGame(), 'anna', { type: 'rollDice' });
    expect(upgradeState(state)).toEqual(state);
  });
});
