import type { StreetTile } from '../data/schema';
import { bankPays, payBank, requireWhole } from './bank';
import { euro } from './money';
import { buildingSellPrice, deedBuyback, holdingOf, HOTEL_LEVEL, isPledged, propertyById } from './queries';
import { RuleError, type Bank, type Game, type Player } from './types';

export function describeLevel(level: number): string {
  if (level === HOTEL_LEVEL) return 'a hotel';
  return level === 1 ? '1 house' : `${level} houses`;
}

/** Swaps a tile's pieces with the Bank's supply. Throws if the Bank does not have the new pieces. */
function swapPieces(bank: Bank, from: number, to: number): void {
  const houses = bank.houses + (from === HOTEL_LEVEL ? 0 : from) - (to === HOTEL_LEVEL ? 0 : to);
  const hotels = bank.hotels + (from === HOTEL_LEVEL ? 1 : 0) - (to === HOTEL_LEVEL ? 1 : 0);
  if (hotels < 0) throw new RuleError('The Bank has no hotels left.');
  if (houses < 0) throw new RuleError('The Bank does not have enough houses left.');
  bank.houses = houses;
  bank.hotels = hotels;
}

/** Players can build on their streets at any time, but not with money that they owe or have bid. */
export function build(game: Game, player: Player, tileId: string, levels: number): void {
  requireWhole(levels, 'The number of levels');
  const { state } = game;
  const { phase } = state;
  const tile = propertyById(game, tileId);
  const holding = holdingOf(state, tileId);
  if (holding.ownerId !== player.id) throw new RuleError(`You do not own ${tile.name}.`);
  if (tile.type !== 'street') throw new RuleError('You can only build on streets.');
  if (!state.settings.allowBuildOnPurchaseTurn && holding.acquiredOnTurn === state.turnNumber) {
    throw new RuleError('You cannot build on the turn you get a property in this game.');
  }
  const target = holding.level + levels;
  if (target > HOTEL_LEVEL) throw new RuleError(`${tile.name} cannot go above a hotel.`);
  if (state.debts.some((debt) => debt.debtorId === player.id)) throw new RuleError('Pay what you owe before you build.');
  const cost = tile.houseCost * levels;
  if (phase.type === 'auction' && phase.highBidderId === player.id && player.cash < cost + phase.highBid) {
    throw new RuleError(`You have the highest bid, so keep ${euro(phase.highBid)} for it.`);
  }
  swapPieces(state.bank, holding.level, target);
  payBank(state, player, cost, `${player.name} built ${tile.name} up to ${describeLevel(target)} for ${euro(cost)}`);
  holding.level = target;
}

export function removeBuildings(game: Game, player: Player, tile: StreetTile, levels: number): void {
  const holding = holdingOf(game.state, tile.id);
  const left = holding.level - levels;
  swapPieces(game.state.bank, holding.level, left);
  holding.level = left;
  bankPays(game.state, player, buildingSellPrice(tile, levels), (paid) => (left > 0
    ? `${player.name} sold buildings in ${tile.name} for ${paid} and kept ${describeLevel(left)}`
    : `${player.name} sold all buildings in ${tile.name} for ${paid}`));
}

export function sellBuildings(game: Game, player: Player, tileId: string, levels: number): void {
  requireWhole(levels, 'The number of levels');
  const tile = propertyById(game, tileId);
  const { ownerId, level } = holdingOf(game.state, tileId);
  if (ownerId !== player.id) throw new RuleError(`You do not own ${tile.name}.`);
  if (tile.type !== 'street' || levels > level) throw new RuleError(`${tile.name} does not have that many buildings.`);
  removeBuildings(game, player, tile, levels);
}

export function sellDeed(game: Game, player: Player, tileId: string): void {
  const tile = propertyById(game, tileId);
  const holding = holdingOf(game.state, tileId);
  if (holding.ownerId !== player.id) throw new RuleError(`You do not own ${tile.name}.`);
  if (holding.level > 0) throw new RuleError(`Sell the buildings in ${tile.name} first.`);
  if (isPledged(game.state, tileId)) throw new RuleError(`${tile.name} is promised to a lender until the loan is repaid.`);
  holding.ownerId = null;
  holding.acquiredOnTurn = null;
  bankPays(game.state, player, deedBuyback(game, tile), (paid) => `${player.name} sold ${tile.name} to the Bank for ${paid}`);
}
