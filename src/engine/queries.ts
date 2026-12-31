import type { StreetTile, Tile } from '../data/schema';
import { floorEuro } from './money';
import { RuleError, type Game, type GameState, type Holding, type Phase, type Player } from './types';

export const HOTEL_LEVEL = 5;

export type PropertyTile = Extract<Tile, { type: 'street' | 'station' | 'utility' }>;

export function isProperty(tile: Tile): tile is PropertyTile {
  return tile.type === 'street' || tile.type === 'station' || tile.type === 'utility';
}

export function playerById(state: GameState, id: string): Player {
  const player = state.players.find((candidate) => candidate.id === id);
  if (!player) throw new RuleError('That player is not in this game.');
  return player;
}

export function activePlayers(state: GameState): Player[] {
  return state.players.filter((player) => !player.bankrupt);
}

/**
 * Whoever declines a property cannot bid on it. With two players left that would leave one bidder,
 * who could have it for €1, so then there are no auctions.
 */
export function auctionsAllowed(state: GameState): boolean {
  return activePlayers(state).length > 2;
}

/** The least that the next bid can be. */
export function lowestBid({ highBid, highBidderId, startPrice }: Extract<Phase, { type: 'auction' }>): number {
  return highBidderId === null ? startPrice : highBid + 1;
}

/** The one player the game is waiting for. For an auction of the Bank, the first of those who still have to answer. */
export function playerToAct(state: GameState): Player {
  if (state.phase.type === 'debt') return playerById(state, state.debts[0]!.debtorId);
  if (state.phase.type === 'auctionInvite') return playerById(state, state.phase.waiting[0]!);
  if (state.phase.type === 'auction') return playerById(state, state.phase.bidders[0]!);
  return playerById(state, state.currentPlayerId);
}

export function propertyById({ data }: Game, tileId: string): PropertyTile {
  const tile = data.board.tiles.find((candidate) => candidate.id === tileId);
  if (!tile || !isProperty(tile)) throw new RuleError('That is not a property.');
  return tile;
}

export function holdingOf(state: GameState, tileId: string): Holding {
  return state.holdings[tileId]!;
}

export function tileUnder({ data }: Game, player: Player): Tile {
  return data.board.tiles[player.position]!;
}

export function propertiesOf({ data, state }: Game, playerId: string): PropertyTile[] {
  return data.board.tiles.filter(isProperty).filter((tile) => holdingOf(state, tile.id).ownerId === playerId);
}

/** A property promised to a lender cannot be sold or traded. */
export function isPledged(state: GameState, tileId: string): boolean {
  return state.p2pLoans.some((loan) => loan.collateralTileId === tileId);
}

// Stock market

export function totalShares(state: GameState): number {
  return state.players.reduce((sum, player) => sum + player.shares, state.bank.anchorShares);
}

export function sharePrice(state: GameState): number {
  return state.bank.marketBackingPool / totalShares(state);
}

/** Whole euros paid for selling this many shares now. */
export function shareValue(state: GameState, shares: number): number {
  const pool = state.bank.marketBackingPool;
  return Math.min(pool, floorEuro((shares * pool) / totalShares(state)));
}

// Bank

/** The most the Bank can pay for anything except GO, which is always paid in full. */
export function bankCash(state: GameState): number {
  return state.bank.operatingReserve + state.bank.marketBackingPool;
}

/** Cash that loans may not touch: one GO payment for every active player. */
export function goReserve({ data, state }: Game): number {
  return data.bank.goSalary * activePlayers(state).length;
}

export function creditLimit(game: Game, playerId: string): number {
  return propertiesOf(game, playerId).reduce((sum, tile) => sum + tile.price, 0);
}

export function availableCredit(game: Game, playerId: string): number {
  return Math.max(0, creditLimit(game, playerId) - playerById(game.state, playerId).bankPrincipalOwed);
}

export function maxBankLoan(game: Game, playerId: string): number {
  const lendable = Math.max(0, game.state.bank.operatingReserve - goReserve(game));
  return Math.min(availableCredit(game, playerId), lendable);
}

export function deedBuyback(game: Game, tile: PropertyTile): number {
  return floorEuro(tile.price * game.state.settings.bankBuybackRate);
}

export function buildingSellPrice(tile: StreetTile, levels: number): number {
  return Math.floor(tile.houseCost / 2) * levels;
}

// Rent

export interface RentModifiers {
  stationMultiplier?: number;
  /** Overrides the normal utility multiplier. */
  utilityMultiplier?: number;
}

/** Rent for landing on an owned property. */
export function rentFor(game: Game, tile: PropertyTile, diceTotal: number, modifiers: RentModifiers = {}): number {
  const { data, state } = game;
  const { ownerId, level } = holdingOf(state, tile.id);
  if (ownerId === null) return 0;
  const owned = propertiesOf(game, ownerId);

  if (tile.type === 'street') {
    const rent = tile.rents[level]!;
    const inGroup = (candidate: Tile) => candidate.type === 'street' && candidate.group === tile.group;
    const ownsGroup = owned.filter(inGroup).length === data.board.tiles.filter(inGroup).length;
    return level === 0 && ownsGroup ? rent * 2 : rent;
  }
  const count = owned.filter((candidate) => candidate.type === tile.type).length;
  if (tile.type === 'station') return data.board.stationRents[count - 1]! * (modifiers.stationMultiplier ?? 1);
  return diceTotal * (modifiers.utilityMultiplier ?? data.board.utilityMultipliers[count - 1]!);
}

// Final score

export function totalBankDebt(player: Player): number {
  return player.bankPrincipalOwed + player.bankInterestOwed;
}

export function netP2PBalance(state: GameState, playerId: string): number {
  return state.p2pLoans.reduce((sum, loan) => {
    if (loan.lenderId === playerId) return sum + loan.remainingAmount;
    if (loan.borrowerId === playerId) return sum - loan.remainingAmount;
    return sum;
  }, 0);
}

/** Everything that counts towards the final score. */
export interface Worth {
  cash: number;
  shares: number;
  properties: number;
  buildings: number;
  bankDebt: number;
  /** What other players owe this player, minus what this player owes them. */
  playerLoans: number;
  total: number;
}

export function worthOf(game: Game, playerId: string): Worth {
  const { state } = game;
  const player = playerById(state, playerId);
  const owned = propertiesOf(game, playerId);
  const cash = player.cash;
  const shares = shareValue(state, player.shares);
  const properties = owned.reduce((sum, tile) => sum + tile.price, 0);
  const buildings = owned.reduce(
    (sum, tile) => sum + (tile.type === 'street' ? holdingOf(state, tile.id).level * tile.houseCost : 0), 0,
  );
  const bankDebt = totalBankDebt(player);
  const playerLoans = netP2PBalance(state, playerId);
  return {
    cash, shares, properties, buildings, bankDebt, playerLoans, total: cash + shares + properties + buildings - bankDebt + playerLoans,
  };
}

export function netWorth(game: Game, playerId: string): number {
  return worthOf(game, playerId).total;
}

/** Active players from best to worst: net worth, then most cash, then least Bank debt. Equal scores share a rank. */
export function standings(game: Game): { playerId: string; netWorth: number; rank: number }[] {
  const scored = activePlayers(game.state).map((player) => ({ player, netWorth: netWorth(game, player.id) }));
  type Scored = (typeof scored)[number];
  const compare = (a: Scored, b: Scored) =>
    b.netWorth - a.netWorth ||
    b.player.cash - a.player.cash ||
    totalBankDebt(a.player) - totalBankDebt(b.player);
  scored.sort(compare);
  return scored.map((entry) => ({
    playerId: entry.player.id,
    netWorth: entry.netWorth,
    rank: scored.findIndex((other) => compare(other, entry) === 0) + 1,
  }));
}
