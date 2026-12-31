import { z } from 'zod';
import { MAX_PLAYERS, openingMoney } from '../engine/money';

const euro = z.int().positive();
const id = z.string().min(1);

const streetTile = z.strictObject({
  id,
  type: z.literal('street'),
  name: z.string().min(1),
  /** A well-known street or square in the city, shown on the property card. */
  street: z.string().min(1).optional(),
  group: z.string().min(1),
  price: euro,
  /** Rent at level 0 (empty), 1-4 (houses) and 5 (hotel). */
  rents: z.array(euro).length(6),
  houseCost: euro,
});
const stationTile = z.strictObject({ id, type: z.literal('station'), name: z.string().min(1), price: euro });
const utilityTile = z.strictObject({ id, type: z.literal('utility'), name: z.string().min(1), price: euro });
const taxTile = z.strictObject({ id, type: z.literal('tax'), name: z.string().min(1), amount: euro });
const cardTile = z.strictObject({
  id,
  type: z.literal('card'),
  name: z.string().min(1),
  deck: z.enum(['chance', 'communityChest']),
});
const cornerTile = z.strictObject({
  id,
  type: z.enum(['go', 'jail', 'freeParking', 'goToJail']),
  name: z.string().min(1),
});

const boardSchema = z.strictObject({
  name: z.string().min(1),
  groupColors: z.record(z.string(), z.string().regex(/^#[0-9a-f]{6}$/i, 'must be a color like #2456a6')),
  stationRents: z.array(euro).min(1),
  utilityMultipliers: z.array(euro).min(1),
  tiles: z
    .array(z.discriminatedUnion('type', [streetTile, stationTile, utilityTile, taxTile, cardTile, cornerTile]))
    .length(40),
});

const cardEffect = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('moveTo'), tileId: id }),
  z.strictObject({ type: z.literal('moveBy'), spaces: z.int() }),
  z.strictObject({ type: z.literal('moveToNearestStation'), rentMultiplier: euro }),
  z.strictObject({ type: z.literal('moveToNearestUtility'), diceMultiplier: euro }),
  z.strictObject({ type: z.literal('collect'), amount: euro }),
  z.strictObject({ type: z.literal('pay'), amount: euro }),
  z.strictObject({ type: z.literal('collectFromEachPlayer'), amount: euro }),
  z.strictObject({ type: z.literal('payEachPlayer'), amount: euro }),
  z.strictObject({ type: z.literal('repairs'), perHouse: euro, perHotel: euro }),
  z.strictObject({ type: z.literal('goToJail') }),
  z.strictObject({ type: z.literal('getOutOfJail') }),
]);
const card = z.strictObject({ id, text: z.string().min(1), effect: cardEffect });
const cardsSchema = z.strictObject({ chance: z.array(card).min(1), communityChest: z.array(card).min(1) });

const bankSchema = z.strictObject({
  currency: z.literal('EUR'),
  denominations: z.array(z.strictObject({ value: euro, count: z.int().nonnegative() })).min(1),
  houses: z.int().nonnegative(),
  hotels: z.int().nonnegative(),
  startingCash: euro,
  goSalary: euro,
  jailFine: euro,
  /** Auctions of unsold properties, held by the Bank itself. */
  bankAuctions: z.strictObject({
    fromRound: z.int().positive(),
    /** The chance of one at the start of each round. */
    chancePercent: z.int().min(0).max(100),
    /** The first bid, as a part of the price on the board. */
    startPricePercent: z.int().min(1).max(1000),
  }),
});

export type Board = z.infer<typeof boardSchema>;
export type Tile = Board['tiles'][number];
export type StreetTile = z.infer<typeof streetTile>;
export type Card = z.infer<typeof card>;
export type CardEffect = z.infer<typeof cardEffect>;
export type Cards = z.infer<typeof cardsSchema>;
export type BankSetup = z.infer<typeof bankSchema>;
export interface GameData {
  board: Board;
  cards: Cards;
  bank: BankSetup;
}

function parseFile<T>(file: string, schema: z.ZodType<T>, value: unknown, problems: string[]): T | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    problems.push(`${file} → ${issue.path.join('.') || 'file'}: ${issue.message}`);
  }
  return undefined;
}

function duplicates<T>(values: T[]): T[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

function checkBoard(board: Board, problems: string[]): void {
  const report = (message: string) => problems.push(`board.json → ${message}`);
  const { tiles } = board;

  for (const tileId of duplicates(tiles.map((tile) => tile.id))) report(`tile id "${tileId}" is used twice`);
  if (tiles[0]?.type !== 'go') report('the first tile must be GO');
  for (const type of ['go', 'jail', 'goToJail'] as const) {
    const count = tiles.filter((tile) => tile.type === type).length;
    if (count !== 1) report(`there must be exactly one "${type}" tile, found ${count}`);
  }

  for (const tile of tiles) {
    if (tile.type !== 'street') continue;
    if (!board.groupColors[tile.group]) report(`${tile.name}: group "${tile.group}" has no color in groupColors`);
    if (tile.rents.some((rent, level) => level > 0 && rent <= tile.rents[level - 1]!)) {
      report(`${tile.name}: rents must go up at every level`);
    }
  }

  const stations = tiles.filter((tile) => tile.type === 'station').length;
  const utilities = tiles.filter((tile) => tile.type === 'utility').length;
  if (stations !== board.stationRents.length) {
    report(`${stations} stations but ${board.stationRents.length} stationRents`);
  }
  if (utilities !== board.utilityMultipliers.length) {
    report(`${utilities} utilities but ${board.utilityMultipliers.length} utilityMultipliers`);
  }
}

function checkCards(cards: Cards, board: Board | undefined, problems: string[]): void {
  const all = [...cards.chance, ...cards.communityChest];
  for (const cardId of duplicates(all.map((entry) => entry.id))) {
    problems.push(`cards.json → card id "${cardId}" is used twice`);
  }
  if (!board) return;
  const tileIds = new Set(board.tiles.map((tile) => tile.id));
  for (const { id: cardId, effect } of all) {
    if (effect.type === 'moveTo' && !tileIds.has(effect.tileId)) {
      problems.push(`cards.json → card "${cardId}" moves to "${effect.tileId}", which is not on the board`);
    }
  }
}

function checkBank(bank: BankSetup, problems: string[]): void {
  for (const value of duplicates(bank.denominations.map((note) => note.value))) {
    problems.push(`bank.json → the €${value} note is listed twice`);
  }
  // Every active player's GO salary must be covered by the operating reserve from the first turn.
  const { supply, operatingReserve } = openingMoney(bank, MAX_PLAYERS);
  if (operatingReserve < bank.goSalary * MAX_PLAYERS) {
    problems.push(`bank.json → €${supply} is too little for ${MAX_PLAYERS} players to start and collect GO`);
  }
}

/** Checks the three data files and returns them typed. Throws one error listing every problem found. */
export function parseGameData(raw: { board: unknown; cards: unknown; bank: unknown }): GameData {
  const problems: string[] = [];
  const board = parseFile('board.json', boardSchema, raw.board, problems);
  const cards = parseFile('cards.json', cardsSchema, raw.cards, problems);
  const bank = parseFile('bank.json', bankSchema, raw.bank, problems);
  if (board) checkBoard(board, problems);
  if (cards) checkCards(cards, board, problems);
  if (bank) checkBank(bank, problems);

  if (!board || !cards || !bank || problems.length > 0) {
    throw new Error(`Game data has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  }
  return { board, cards, bank };
}
