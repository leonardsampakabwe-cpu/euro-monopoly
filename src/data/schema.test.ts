import { describe, expect, it } from 'vitest';
import { totalCashSupply } from '../engine/money';
import { gameData } from './index';
import { parseGameData, type GameData, type StreetTile } from './schema';

/** Loads a copy of the real data after changing it, to prove bad data is rejected. */
function load(change: (data: GameData) => void): GameData {
  const copy = structuredClone(gameData);
  change(copy);
  return parseGameData(copy);
}

function firstStreet(data: GameData): StreetTile {
  return data.board.tiles.find((tile) => tile.type === 'street')!;
}

// These describe the standard set. Update them if your own set differs.
describe('the data files', () => {
  it('hold the current standard money supply', () => {
    expect(totalCashSupply(gameData.bank)).toBe(20_580);
  });

  it('hold a standard 40-tile board', () => {
    const { tiles } = gameData.board;
    const count = (type: string) => tiles.filter((tile) => tile.type === type).length;
    expect(tiles).toHaveLength(40);
    expect(['street', 'station', 'utility', 'card', 'tax'].map(count)).toEqual([22, 4, 2, 6, 2]);
    expect([0, 10, 20, 30].map((i) => tiles[i]!.type)).toEqual(['go', 'jail', 'freeParking', 'goToJail']);
  });

  it('give every color group 2 or 3 streets', () => {
    const sizes: Record<string, number> = {};
    for (const tile of gameData.board.tiles) {
      if (tile.type === 'street') sizes[tile.group] = (sizes[tile.group] ?? 0) + 1;
    }
    expect(Object.values(sizes).sort()).toEqual([2, 2, 3, 3, 3, 3, 3, 3]);
  });

  it('hold two decks of 16 cards', () => {
    expect(gameData.cards.chance).toHaveLength(16);
    expect(gameData.cards.communityChest).toHaveLength(16);
  });
});

describe('parseGameData', () => {
  it('rejects a price that is not a whole number', () => {
    expect(() => load((data) => { firstStreet(data).price = 60.5; })).toThrow(/board\.json → tiles\.\d+\.price/);
  });

  it('rejects a card that moves to a tile not on the board', () => {
    expect(() => load((data) => {
      data.cards.chance[0]!.effect = { type: 'moveTo', tileId: 'nowhere' };
    })).toThrow(/moves to "nowhere"/);
  });

  it('rejects two tiles with the same id', () => {
    expect(() => load((data) => { data.board.tiles[39]!.id = data.board.tiles[0]!.id; })).toThrow(/is used twice/);
  });

  it('rejects rents that do not increase', () => {
    expect(() => load((data) => { firstStreet(data).rents[2] = 1; })).toThrow(/rents must go up/);
  });

  it('rejects a bank too small to pay GO', () => {
    expect(() => load((data) => {
      data.bank.denominations = [{ value: 1, count: data.bank.startingCash * 8 }];
    })).toThrow(/too little for 8 players/);
  });

  it('reports every problem at once', () => {
    expect(() => load((data) => {
      data.cards.chance[0]!.effect = { type: 'moveTo', tileId: 'nowhere' };
      data.bank.denominations.push({ ...data.bank.denominations[0]! });
    })).toThrow(/2 problem\(s\)/);
  });
});
