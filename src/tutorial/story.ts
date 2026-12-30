import { gameData } from '../data';
import {
  createGame, holdingOf, isProperty, playerById, sharePrice, type Game, type GameState, type Piece,
} from '../engine';
import { rollTwoDice } from '../engine/random';

// The examples of the tour. They are real games, only set up halfway.

export const ME = 'you';
export const ZOE = 'zoe';
export const BRUNO = 'bruno';
export const BANK = 'bank';

/** Tiles by their place on the board. The names and prices come from data/board.json. */
export const SPOT = {
  go: 0, second: 3, incomeTax: 4, first: 6, chance: 7, jail: 10, eastStation: 15, orange: 16, lisbon: 18, freeParking: 20, red: 24, green: 31, dearest: 39,
} as const;

const { tiles } = gameData.board;
export const nameOf = (index: number) => tiles[index]!.name;
export const idOf = (index: number) => tiles[index]!.id;
export function priceOf(index: number): number {
  const tile = tiles[index]!;
  return isProperty(tile) ? tile.price : tile.type === 'tax' ? tile.amount : 0;
}
export function streetAt(index: number) {
  const tile = tiles[index]!;
  if (tile.type !== 'street') throw new Error(`The tour needs a street on tile ${index}.`);
  return tile;
}
/** All tiles with the same color. */
export const groupOf = (index: number) => {
  const { group } = streetAt(index);
  return tiles.flatMap((tile, other) => (tile.type === 'street' && tile.group === group ? [other] : []));
};
export const stations = tiles.flatMap((tile, index) => (tile.type === 'station' ? [index] : []));
export const utilities = tiles.flatMap((tile, index) => (tile.type === 'utility' ? [index] : []));

/** A copy of the game with something changed by hand. */
export function edit(game: Game, change: (state: GameState) => void): Game {
  const state = structuredClone(game.state);
  change(state);
  return { data: game.data, state };
}

export function own(state: GameState, owner: string, spots: readonly number[], level = 0): void {
  for (const spot of spots) {
    const holding = holdingOf(state, idOf(spot));
    Object.assign(holding, { ownerId: owner, level });
  }
}

export function place(state: GameState, positions: Record<string, number>): void {
  for (const [id, position] of Object.entries(positions)) playerById(state, id).position = position;
}

/** Whose turn it is, with everything about an earlier turn put away. */
export function turnOf(state: GameState, id: string): void {
  Object.assign(state, { currentPlayerId: id, mustRoll: true, doublesInARow: 0, lastRoll: null, lastCardId: null, phase: { type: 'turn' } });
}

/** Makes the next throw come out like this. The dice of the game itself are never touched. */
export function withDice(game: Game, [first, second]: [number, number]): Game {
  for (let seed = 1; ; seed++) {
    const [a, b] = rollTwoDice({ randomSeed: seed });
    if (a === first && b === second) return edit(game, (state) => { state.randomSeed = seed; });
  }
}

/** You against Zoe and Bruno, who take a piece you did not choose. */
export function newStory(piece: Piece): Game {
  const free = (['car', 'balloon', 'penguin'] as const).filter((other) => other !== piece);
  return createGame(gameData, {
    players: [
      { id: ME, name: 'You', piece, color: 'red' },
      { id: ZOE, name: 'Zoe', piece: free[0]!, color: 'purple' },
      { id: BRUNO, name: 'Bruno', piece: free[1]!, color: 'blue' },
    ],
    seed: 7, now: 0,
  });
}

/** All eight pieces on GO. */
export function parade(): Game {
  const names = ['Ship', 'Penguin', 'Rider', 'Car', 'Sleigh', 'Rocket', 'Balloon', 'T. rex'];
  return createGame(gameData, { players: names.map((name) => ({ id: name, name })), seed: 7, now: 0 });
}

/** Adds the price of now to the chart. */
export const nextPrice = (game: Game) => edit(game, (state) => { state.priceHistory.push(sharePrice(state)); });
