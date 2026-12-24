import type {
  BankConfig,
  BankState,
  DebtRescueSummary,
  GameState,
  OwnableTileConfig,
  PlayerRanking,
  PlayerState,
  StreetTileConfig,
  TileConfig,
} from './types';

export function isOwnableTile(tile: TileConfig): tile is OwnableTileConfig {
  return tile.type === 'street' || tile.type === 'station' || tile.type === 'utility';
}

export function isStreetTile(tile: TileConfig): tile is StreetTileConfig {
  return tile.type === 'street';
}

export function calculateTotalBillSupply(bankConfig: BankConfig): number {
  return bankConfig.bills.reduce((sum, bill) => sum + bill.denomination * bill.count, 0);
}

export function calculateTotalPlayerShares(players: readonly PlayerState[]): number {
  return players.reduce((sum, p) => sum + p.shares, 0);
}

export function calculateTotalShares(state: Pick<GameState, 'bank' | 'players'>): number {
  return state.bank.bankAnchorShares + calculateTotalPlayerShares(state.players);
}

export function calculateSharePrice(state: Pick<GameState, 'bank' | 'players'>): number {
  const totalShares = calculateTotalShares(state);
  if (totalShares <= 0) return 0;
  return state.bank.marketBackingPool / totalShares;
}

/**
 * Normal Bank inflows split 50% to operatingReserve and 50% to marketBackingPool.
 * For odd Euro amounts, integer conservation holds: toOperating + toMarket === amount.
 */
export function applyNormalBankInflow(bank: BankState, amount: number): BankState {
  if (amount <= 0) return bank;
  const toMarket = Math.floor(amount / 2);
  const toOperating = amount - toMarket;
  return {
    ...bank,
    operatingReserve: bank.operatingReserve + toOperating,
    marketBackingPool: bank.marketBackingPool + toMarket,
  };
}

/**
 * Bank outflows are paid from operatingReserve first; only shortfalls draw from marketBackingPool.
 * Cash is never conjured out of thin air: if total Bank reserves are less than requested,
 * actualPaid is capped at available Bank reserves.
 */
export function applyBankOutflow(
  bank: BankState,
  requestedAmount: number,
): { bank: BankState; actualPaid: number; drewFromMarket: number } {
  if (requestedAmount <= 0) {
    return { bank, actualPaid: 0, drewFromMarket: 0 };
  }

  const fromOperating = Math.min(bank.operatingReserve, requestedAmount);
  const remainingNeeded = requestedAmount - fromOperating;
  const fromMarket = Math.min(bank.marketBackingPool, remainingNeeded);
  const actualPaid = fromOperating + fromMarket;

  return {
    bank: {
      ...bank,
      operatingReserve: bank.operatingReserve - fromOperating,
      marketBackingPool: bank.marketBackingPool - fromMarket,
    },
    actualPaid,
    drewFromMarket: fromMarket,
  };
}

export function calculateCreditLimit(state: GameState, playerId: string): number {
  let limit = 0;
  for (const tile of state.config.board.tiles) {
    if (!isOwnableTile(tile)) continue;
    const prop = state.properties[tile.id];
    if (prop && prop.ownerId === playerId) {
      limit += tile.price;
    }
  }
  return limit;
}

export function calculateAvailableCredit(state: GameState, playerId: string): number {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.isBankrupt) return 0;
  const creditLimit = calculateCreditLimit(state, playerId);
  return Math.max(0, creditLimit - player.bankPrincipalOwed);
}

export function calculateNetP2PBalance(state: GameState, playerId: string): number {
  let balance = 0;
  for (const loan of state.p2pLoans) {
    if (loan.lenderId === playerId) {
      balance += loan.remainingAmount;
    }
    if (loan.borrowerId === playerId) {
      balance -= loan.remainingAmount;
    }
  }
  return balance;
}

export function calculatePlayerBreakdown(state: GameState, playerId: string): PlayerRanking {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    throw new Error(`Unknown player: ${playerId}`);
  }

  const sharePrice = calculateSharePrice(state);
  const shareValue = Math.floor(player.shares * sharePrice);

  let propertyValue = 0;
  let buildingValue = 0;

  for (const tile of state.config.board.tiles) {
    if (!isOwnableTile(tile)) continue;
    const prop = state.properties[tile.id];
    if (prop && prop.ownerId === player.id) {
      propertyValue += tile.price;
      if (isStreetTile(tile) && prop.buildings > 0) {
        buildingValue += prop.buildings * tile.houseCost;
      }
    }
  }

  const totalBankDebt = player.bankPrincipalOwed + player.bankInterestOwed;
  const netP2PBalance = calculateNetP2PBalance(state, player.id);

  const netWorth =
    player.cash +
    shareValue +
    propertyValue +
    buildingValue -
    totalBankDebt +
    netP2PBalance;

  return {
    playerId: player.id,
    name: player.name,
    isBankrupt: player.isBankrupt,
    netWorth,
    cash: player.cash,
    shareValue,
    propertyValue,
    buildingValue,
    totalBankDebt,
    netP2PBalance,
  };
}

export function calculateNetWorth(state: GameState, playerId: string): number {
  return calculatePlayerBreakdown(state, playerId).netWorth;
}

/**
 * Ranks players according to RULES.md:
 * 1. Highest netWorth
 * 2. Highest liquid cash
 * 3. Lowest totalBankDebt
 */
export function rankPlayers(state: GameState): PlayerRanking[] {
  const rankings = state.players.map((p) => calculatePlayerBreakdown(state, p.id));
  rankings.sort((a, b) => {
    // In lastPlayerStanding, a surviving player always beats bankrupt players
    if (state.config.rules.endTrigger.type === 'lastPlayerStanding' && a.isBankrupt !== b.isBankrupt) {
      return a.isBankrupt ? 1 : -1;
    }
    if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
    if (b.cash !== a.cash) return b.cash - a.cash;
    return a.totalBankDebt - b.totalBankDebt;
  });
  return rankings;
}

export function getTotalCashInSystem(state: GameState): number {
  const playerCash = state.players.reduce((sum, p) => sum + p.cash, 0);
  return playerCash + state.bank.operatingReserve + state.bank.marketBackingPool;
}

export function getTotalBuildingsInSystem(state: GameState): {
  housesOnBoard: number;
  hotelsOnBoard: number;
  totalHouses: number;
  totalHotels: number;
} {
  let housesOnBoard = 0;
  let hotelsOnBoard = 0;
  for (const prop of Object.values(state.properties)) {
    if (prop.buildings >= 1 && prop.buildings <= 4) {
      housesOnBoard += prop.buildings;
    } else if (prop.buildings === 5) {
      hotelsOnBoard += 1;
    }
  }
  return {
    housesOnBoard,
    hotelsOnBoard,
    totalHouses: housesOnBoard + state.bank.housesAvailable,
    totalHotels: hotelsOnBoard + state.bank.hotelsAvailable,
  };
}

/**
 * Computes a complete summary of emergency rescue options for the active debtor
 * during DEBT_RESOLUTION (powers the Guided Debt Rescue UI).
 */
export function getDebtRescueSummary(state: GameState): DebtRescueSummary | null {
  const activeDebt = state.pendingDebts[0];
  if (!activeDebt) return null;
  const player = state.players.find((p) => p.id === activeDebt.debtorId);
  if (!player) return null;

  const sharePrice = calculateSharePrice(state);
  const liquidatableShareValue = Math.floor(player.shares * sharePrice);
  const availableCredit = calculateAvailableCredit(state, player.id);
  const maxBankLoanNow = Math.min(availableCredit, state.bank.operatingReserve);

  let sellableBuildingValue = 0;
  let sellableDeedValue = 0;
  const buybackRate = state.config.rules.bankBuybackRate;

  for (const tile of state.config.board.tiles) {
    if (!isOwnableTile(tile)) continue;
    const prop = state.properties[tile.id];
    if (!prop || prop.ownerId !== player.id) continue;

    if (isStreetTile(tile) && prop.buildings > 0) {
      sellableBuildingValue += Math.floor(tile.houseCost * 0.5) * prop.buildings;
    }
    if (prop.buildings === 0) {
      sellableDeedValue += Math.floor(tile.price * buybackRate);
    }
  }

  const shortfall = Math.max(0, activeDebt.amount - player.cash);

  return {
    debtorId: player.id,
    debtAmount: activeDebt.amount,
    currentCash: player.cash,
    shortfall,
    canPayNow: player.cash >= activeDebt.amount,
    liquidatableShareValue,
    maxBankLoanNow,
    sellableBuildingValue,
    sellableDeedValue,
  };
}
