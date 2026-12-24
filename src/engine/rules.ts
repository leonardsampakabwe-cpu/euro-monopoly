import { isOwnableTile, isStreetTile } from './economy';
import type { ColorGroup, GameState, TileConfig } from './types';

export function getTile(state: GameState, tileId: number): TileConfig {
  const tile = state.config.board.tiles[tileId];
  if (!tile || tile.id !== tileId) {
    const found = state.config.board.tiles.find((t) => t.id === tileId);
    if (!found) {
      throw new Error(`Tile not found: ${tileId}`);
    }
    return found;
  }
  return tile;
}

export function ownsFullColorGroup(
  state: GameState,
  playerId: string,
  colorGroup: ColorGroup,
): boolean {
  const group = state.config.board.colorGroups[colorGroup];
  if (!group || group.tileIds.length === 0) return false;
  return group.tileIds.every((id) => state.properties[id]?.ownerId === playerId);
}

export function countOwnedStations(state: GameState, ownerId: string): number {
  let count = 0;
  for (const tile of state.config.board.tiles) {
    if (tile.type === 'station' && state.properties[tile.id]?.ownerId === ownerId) {
      count += 1;
    }
  }
  return count;
}

export function countOwnedUtilities(state: GameState, ownerId: string): number {
  let count = 0;
  for (const tile of state.config.board.tiles) {
    if (tile.type === 'utility' && state.properties[tile.id]?.ownerId === ownerId) {
      count += 1;
    }
  }
  return count;
}

export interface RentOverrides {
  stationMultiplier?: number;
  utilityDiceMultiplierOverride?: number;
}

export function calculateRent(
  state: GameState,
  tileId: number,
  diceTotal: number,
  overrides?: RentOverrides,
): number {
  const tile = getTile(state, tileId);
  const prop = state.properties[tileId];
  if (!prop || !prop.ownerId) return 0;

  if (tile.type === 'street') {
    if (prop.buildings === 0) {
      const base = tile.rents[0];
      const hasFullSet = ownsFullColorGroup(state, prop.ownerId, tile.colorGroup);
      return hasFullSet ? base * 2 : base;
    }
    const level = Math.min(5, Math.max(1, prop.buildings));
    return tile.rents[level];
  }

  if (tile.type === 'station') {
    const ownedCount = countOwnedStations(state, prop.ownerId);
    if (ownedCount <= 0) return 0;
    const baseRent = tile.rents[Math.min(ownedCount, tile.rents.length) - 1];
    return baseRent * (overrides?.stationMultiplier ?? 1);
  }

  if (tile.type === 'utility') {
    const ownedCount = countOwnedUtilities(state, prop.ownerId);
    if (ownedCount <= 0) return 0;
    const multiplier =
      overrides?.utilityDiceMultiplierOverride ??
      tile.diceMultipliers[Math.min(ownedCount, tile.diceMultipliers.length) - 1];
    return diceTotal * multiplier;
  }

  return 0;
}

export interface UpgradeQuote {
  ok: true;
  tileId: number;
  fromLevel: number;
  toLevel: number;
  cost: number;
  /** Positive = returned to bank, negative = taken from bank */
  housesBankDelta: number;
  /** Positive = returned to bank, negative = taken from bank */
  hotelsBankDelta: number;
}

export interface QuoteError {
  ok: false;
  error: string;
}

export function getUpgradeQuote(
  state: GameState,
  playerId: string,
  tileId: number,
  targetLevel: number,
): UpgradeQuote | QuoteError {
  const activePlayer = state.players[state.currentPlayerIndex];
  if (!activePlayer || activePlayer.id !== playerId) {
    return { ok: false, error: 'You can only build during your own turn.' };
  }
  if (state.phase !== 'POST_ROLL') {
    return { ok: false, error: 'You can only build after landing on a street.' };
  }
  if (activePlayer.isBankrupt) {
    return { ok: false, error: 'Bankrupt players cannot build.' };
  }
  if (activePlayer.position !== tileId) {
    return { ok: false, error: 'Build-Where-You-Land: you may only build on the tile you are standing on.' };
  }

  const tile = getTile(state, tileId);
  if (!isStreetTile(tile)) {
    return { ok: false, error: 'Only street properties can be upgraded.' };
  }

  const prop = state.properties[tileId];
  if (!prop || prop.ownerId !== playerId) {
    return { ok: false, error: 'You do not own this street.' };
  }

  if (
    state.purchasedTileIdThisTurn === tileId &&
    !state.config.rules.allowBuildOnPurchaseTurn
  ) {
    return { ok: false, error: 'Building on the same turn you purchased this property is disabled.' };
  }

  if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > 5) {
    return { ok: false, error: 'Target building level must be an integer between 1 and 5.' };
  }

  const fromLevel = prop.buildings;
  if (targetLevel <= fromLevel) {
    return { ok: false, error: `Tile is already at level ${fromLevel}.` };
  }

  const levelsAdded = targetLevel - fromLevel;
  const cost = levelsAdded * tile.houseCost;

  if (activePlayer.cash < cost) {
    return { ok: false, error: `Insufficient cash: need €${cost}, have €${activePlayer.cash}.` };
  }

  let housesBankDelta = 0;
  let hotelsBankDelta = 0;

  if (targetLevel <= 4) {
    if (state.bank.housesAvailable < levelsAdded) {
      return {
        ok: false,
        error: `Not enough houses in Bank: need ${levelsAdded}, only ${state.bank.housesAvailable} available.`,
      };
    }
    housesBankDelta = -levelsAdded;
  } else {
    // Upgrading directly to Hotel (Level 5): consumes 1 Hotel, returns any existing houses (0..4)
    if (state.bank.hotelsAvailable < 1) {
      return { ok: false, error: 'No hotels left in the Bank.' };
    }
    hotelsBankDelta = -1;
    housesBankDelta = fromLevel;
  }

  return {
    ok: true,
    tileId,
    fromLevel,
    toLevel: targetLevel,
    cost,
    housesBankDelta,
    hotelsBankDelta,
  };
}

export interface DowngradeQuote {
  ok: true;
  tileId: number;
  fromLevel: number;
  toLevel: number;
  refund: number;
  /** Positive = returned to bank, negative = taken from bank */
  housesBankDelta: number;
  /** Positive = returned to bank, negative = taken from bank */
  hotelsBankDelta: number;
}

export function getDowngradeQuote(
  state: GameState,
  playerId: string,
  tileId: number,
  targetLevel: number,
): DowngradeQuote | QuoteError {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.isBankrupt) {
    return { ok: false, error: 'Invalid or bankrupt player.' };
  }

  const isDebtSelf =
    state.phase === 'DEBT_RESOLUTION' && state.pendingDebts[0]?.debtorId === playerId;
  const isOwnTurn =
    state.players[state.currentPlayerIndex]?.id === playerId &&
    (state.phase === 'PRE_ROLL' || state.phase === 'POST_ROLL');

  if (!isDebtSelf && !isOwnTurn) {
    return { ok: false, error: 'You can only sell buildings on your turn or during debt resolution.' };
  }

  const tile = getTile(state, tileId);
  if (!isStreetTile(tile)) {
    return { ok: false, error: 'Only street properties have buildings.' };
  }

  const prop = state.properties[tileId];
  if (!prop || prop.ownerId !== playerId) {
    return { ok: false, error: 'You do not own this street.' };
  }

  if (!Number.isInteger(targetLevel) || targetLevel < 0 || targetLevel >= prop.buildings) {
    return {
      ok: false,
      error: `Target level must be an integer between 0 and ${prop.buildings - 1}.`,
    };
  }

  const fromLevel = prop.buildings;
  const levelsRemoved = fromLevel - targetLevel;
  const refund = levelsRemoved * Math.floor(tile.houseCost * 0.5);

  let housesBankDelta = 0;
  let hotelsBankDelta = 0;

  if (fromLevel <= 4) {
    housesBankDelta = levelsRemoved;
  } else {
    // Selling down from Hotel (5)
    hotelsBankDelta = 1;
    if (targetLevel > 0) {
      if (state.bank.housesAvailable < targetLevel) {
        return {
          ok: false,
          error: `Bank only has ${state.bank.housesAvailable} houses available to replace this hotel; downgrade to a lower level (or 0).`,
        };
      }
      housesBankDelta = -targetLevel;
    }
  }

  return {
    ok: true,
    tileId,
    fromLevel,
    toLevel: targetLevel,
    refund,
    housesBankDelta,
    hotelsBankDelta,
  };
}

export function getDeedBuybackQuote(
  state: GameState,
  playerId: string,
  tileId: number,
): { ok: true; payout: number } | QuoteError {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.isBankrupt) {
    return { ok: false, error: 'Invalid or bankrupt player.' };
  }

  const isDebtSelf =
    state.phase === 'DEBT_RESOLUTION' && state.pendingDebts[0]?.debtorId === playerId;
  const isOwnTurn =
    state.players[state.currentPlayerIndex]?.id === playerId &&
    (state.phase === 'PRE_ROLL' || state.phase === 'POST_ROLL');

  if (!isDebtSelf && !isOwnTurn) {
    return { ok: false, error: 'You can only sell deeds back to the Bank on your turn or during debt resolution.' };
  }

  const tile = getTile(state, tileId);
  if (!isOwnableTile(tile)) {
    return { ok: false, error: 'This tile is not an ownable property.' };
  }

  const prop = state.properties[tileId];
  if (!prop || prop.ownerId !== playerId) {
    return { ok: false, error: 'You do not own this property.' };
  }

  if (prop.buildings > 0) {
    return { ok: false, error: 'You must sell all buildings on this property before selling the deed back to the Bank.' };
  }

  const payout = Math.floor(tile.price * state.config.rules.bankBuybackRate);
  return { ok: true, payout };
}

export function countPlayerBuildings(state: GameState, playerId: string): { houses: number; hotels: number } {
  let houses = 0;
  let hotels = 0;
  for (const prop of Object.values(state.properties)) {
    if (prop.ownerId !== playerId) continue;
    if (prop.buildings >= 1 && prop.buildings <= 4) {
      houses += prop.buildings;
    } else if (prop.buildings === 5) {
      hotels += 1;
    }
  }
  return { houses, hotels };
}

export function findNearestTileOfType(
  state: GameState,
  fromPosition: number,
  tileType: 'station' | 'utility',
): { tileId: number; passedGo: boolean } {
  const totalTiles = state.config.board.tiles.length;
  for (let step = 1; step <= totalTiles; step++) {
    const idx = (fromPosition + step) % totalTiles;
    if (state.config.board.tiles[idx]?.type === tileType) {
      return {
        tileId: idx,
        passedGo: fromPosition + step >= totalTiles,
      };
    }
  }
  throw new Error(`No tile of type ${tileType} found on board.`);
}
