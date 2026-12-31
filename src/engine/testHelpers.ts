import { expect } from 'vitest';
import { gameData } from '../data';
import {
  activePlayers, applyAction, createGame, holdingOf, playerById, shareValue, type Action, type Game, type GameState,
  type Settings,
} from './index';
import { rollTwoDice } from './random';

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Move = Without<Action, 'playerId'>;

export function newGame(names = ['anna', 'ben', 'cleo'], settings: Partial<Settings> = {}, seed = 1): Game {
  return createGame(gameData, { players: names.map((name) => ({ id: name, name })), settings, seed, now: 0 });
}

export function act(game: Game, playerId: string, move: Move, now = 0): Game {
  return applyAction(game, { ...move, playerId } as Action, now);
}

/** Returns a copy of the game with some state changed. */
export function withState(game: Game, change: (state: GameState) => void): Game {
  const state = structuredClone(game.state);
  change(state);
  return { data: game.data, state };
}

export function positionOf(tileId: string): number {
  const index = gameData.board.tiles.findIndex((tile) => tile.id === tileId);
  if (index < 0) throw new Error(`No tile ${tileId}`);
  return index;
}

/** Gives a player properties, taking pieces from the Bank for any buildings. */
export function give(game: Game, playerId: string, tiles: Record<string, number>): Game {
  return withState(game, (state) => {
    for (const [tileId, level] of Object.entries(tiles)) {
      state.holdings[tileId] = { ownerId: playerId, level, acquiredOnTurn: 0 };
      if (level === 5) state.bank.hotels -= 1;
      else state.bank.houses -= level;
    }
  });
}

/** Sets a player's cash. The difference moves to or from the operating reserve, so no money appears. */
export function setCash(game: Game, playerId: string, cash: number): Game {
  return withState(game, (state) => {
    const player = playerById(state, playerId);
    state.bank.operatingReserve += player.cash - cash;
    player.cash = cash;
  });
}

const seedFor = new Map<string, number>();

/** Places the current player so that rolling these dice lands them on the tile, then rolls. Tiles just after GO also pay GO. */
export function rollOnto(game: Game, tileId: string, dice: [number, number] = [1, 2]): Game {
  const size = gameData.board.tiles.length;
  const placed = withState(game, (state) => {
    playerById(state, state.currentPlayerId).position = (positionOf(tileId) - dice[0] - dice[1] + size) % size;
  });
  return roll(placed, dice);
}

/** Rolls chosen dice by finding a seed that gives them. */
export function roll(game: Game, dice: [number, number]): Game {
  const key = dice.join();
  if (!seedFor.has(key)) {
    let seed = 0;
    while (rollTwoDice({ randomSeed: seed }).join() !== key) seed++;
    seedFor.set(key, seed);
  }
  const ready = withState(game, (state) => { state.randomSeed = seedFor.get(key)!; });
  return act(ready, game.state.currentPlayerId, { type: 'rollDice' });
}

export function cash(game: Game, playerId: string): number {
  return playerById(game.state, playerId).cash;
}

function check(condition: boolean, message: string): void {
  if (!condition) expect.fail(message);
}

/** Every promise RULES.md makes that must hold after any action. Uses plain checks because it runs very often. */
export function assertInvariants(game: Game): void {
  const { state, data } = game;
  const { bank, players, p2pLoans } = state;

  const wholeAmounts = [
    bank.operatingReserve, bank.marketBackingPool, bank.emergencyIssued, bank.houses, bank.hotels,
    ...players.flatMap((p) => [p.cash, p.bankPrincipalOwed, p.bankInterestOwed]),
  ];
  for (const amount of wholeAmounts) check(Number.isSafeInteger(amount) && amount >= 0, `Bad amount ${amount}`);

  const allCash = players.reduce((sum, p) => sum + p.cash, bank.operatingReserve + bank.marketBackingPool);
  check(allCash === state.startingSupply + bank.emergencyIssued, `Cash does not add up: ${allCash}`);

  const holdings = Object.values(state.holdings);
  const housesInUse = holdings.reduce((sum, h) => sum + (h.level < 5 ? h.level : 0), 0);
  check(bank.houses + housesInUse === data.bank.houses, 'Houses do not add up');
  check(bank.hotels + holdings.filter((h) => h.level === 5).length === data.bank.hotels, 'Hotels do not add up');

  const active = new Set(activePlayers(state).map((p) => p.id));
  for (const { ownerId, level } of holdings) {
    check(ownerId === null ? level === 0 : active.has(ownerId), 'A property has a bad owner');
  }

  if (state.phase.type === 'auction') {
    const { bidders, highBid, highBidderId, startPrice, byBank } = state.phase;
    check(bidders.every((id) => active.has(id)), 'A player who is out can bid');
    if (!byBank) {
      check(!bidders.includes(state.currentPlayerId), 'The player who declined can bid');
      check(active.size > 2, 'An auction with two players');
    }
    check(!byBank || bidders.length > 1, 'A player is alone in an auction of the Bank');
    check(highBidderId === null || highBid >= startPrice, 'A bid below the start price');
    check(highBidderId === null || playerById(state, highBidderId).cash >= highBid, 'The highest bidder cannot pay');
  }

  if (state.phase.type === 'auctionInvite') {
    const { waiting, joined, tileId } = state.phase;
    const asked = [...waiting, ...joined];
    check(waiting.length > 0 && asked.length > 1 && new Set(asked).size === asked.length, 'A bad invite');
    check(asked.every((id) => active.has(id)), 'A player who is out is invited');
    check(holdingOf(state, tileId).ownerId === null, 'The Bank offers a property that is not its own');
  }

  const cardsHeld = players.reduce((sum, p) => sum + p.jailCards.length, 0);
  const cardsInDecks = state.decks.chance.length + state.decks.communityChest.length;
  check(cardsInDecks + cardsHeld === data.cards.chance.length + data.cards.communityChest.length, 'A card is missing');

  const pledges = p2pLoans.flatMap((loan) => (loan.collateralTileId === null ? [] : [loan.collateralTileId]));
  check(new Set(pledges).size === pledges.length, 'A property is promised twice');
  for (const { remainingAmount, lenderId, borrowerId, collateralTileId } of p2pLoans) {
    check(Number.isSafeInteger(remainingAmount) && remainingAmount > 0, 'A loan has a bad amount');
    check(active.has(lenderId) && active.has(borrowerId) && lenderId !== borrowerId, 'A loan has a bad player');
    if (collateralTileId !== null) {
      check(holdingOf(state, collateralTileId).ownerId === borrowerId, 'The borrower lost a promised property');
    }
  }

  for (const { shares } of players) check(Number.isFinite(shares) && shares >= 0, `Bad shares ${shares}`);
  const quotedToAll = players.reduce((sum, p) => sum + shareValue(state, p.shares), 0);
  check(quotedToAll <= bank.marketBackingPool, 'The market cannot pay everyone');
}
