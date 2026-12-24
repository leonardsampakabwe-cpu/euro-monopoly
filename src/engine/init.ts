import { calculateSharePrice, calculateTotalBillSupply, isOwnableTile } from './economy';
import { normalizeSeed, shuffleArray } from './rng';
import type {
  BankConfig,
  BoardConfig,
  CardsConfig,
  GameRulesConfig,
  GameState,
  PlayerSetup,
  PlayerState,
  PropertyState,
} from './types';

export interface CreateGameParams {
  bankConfig: BankConfig;
  boardConfig: BoardConfig;
  cardsConfig: CardsConfig;
  players: PlayerSetup[];
  rules?: Partial<GameRulesConfig>;
  seed?: number;
  startedAtMs?: number;
}

export function createGame(params: CreateGameParams): GameState {
  const { bankConfig, boardConfig, cardsConfig } = params;

  if (params.players.length < 2) {
    throw new Error('At least 2 players are required to start a game.');
  }

  const uniqueIds = new Set(params.players.map((p) => p.id));
  if (uniqueIds.size !== params.players.length) {
    throw new Error('All players must have unique IDs.');
  }

  const totalBillSupply = calculateTotalBillSupply(bankConfig);
  const totalStartingCash = params.players.length * bankConfig.startingCashPerPlayer;

  if (totalStartingCash > totalBillSupply) {
    throw new Error(
      `Finite Bank cash (€${totalBillSupply}) is insufficient to deal €${bankConfig.startingCashPerPlayer} to ${params.players.length} players.`,
    );
  }

  const remainingBankCash = totalBillSupply - totalStartingCash;
  const marketBackingPool = Math.floor(
    remainingBankCash * bankConfig.stockMarket.marketBackingRatio,
  );
  const operatingReserve = remainingBankCash - marketBackingPool;

  const rules: GameRulesConfig = {
    allowBuildOnPurchaseTurn: params.rules?.allowBuildOnPurchaseTurn ?? true,
    bankBuybackRate: params.rules?.bankBuybackRate ?? bankConfig.loans.defaultBankBuybackRate,
    allowClassicMortgage:
      params.rules?.allowClassicMortgage ?? bankConfig.loans.allowClassicMortgage,
    endTrigger: params.rules?.endTrigger ?? { type: 'lastPlayerStanding' },
  };

  let rngState = normalizeSeed(params.seed ?? 1337);
  const [chanceDeck, rng1] = shuffleArray(
    cardsConfig.chance.map((c) => c.id),
    rngState,
  );
  const [communityChestDeck, rng2] = shuffleArray(
    cardsConfig.communityChest.map((c) => c.id),
    rng1,
  );
  rngState = rng2;

  const players: PlayerState[] = params.players.map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    cash: bankConfig.startingCashPerPlayer,
    position: 0,
    inJail: false,
    jailTurns: 0,
    getOutOfJailCards: 0,
    shares: 0,
    bankPrincipalOwed: 0,
    bankInterestOwed: 0,
    isBankrupt: false,
  }));

  const properties: Record<number, PropertyState> = {};
  for (const tile of boardConfig.tiles) {
    if (isOwnableTile(tile)) {
      properties[tile.id] = {
        tileId: tile.id,
        ownerId: null,
        buildings: 0,
      };
    }
  }

  const bank = {
    initialTotalCashSupply: totalBillSupply,
    operatingReserve,
    marketBackingPool,
    housesAvailable: bankConfig.buildings.houses,
    hotelsAvailable: bankConfig.buildings.hotels,
    bankAnchorShares: bankConfig.stockMarket.bankAnchorShares,
  };

  const initialSharePrice = calculateSharePrice({ bank, players });

  return {
    config: {
      bank: bankConfig,
      board: boardConfig,
      cards: cardsConfig,
      rules,
    },
    rngState,
    startedAtMs: params.startedAtMs ?? 0,
    stepCount: 0,
    round: 1,
    currentPlayerIndex: 0,
    phase: 'PRE_ROLL',
    consecutiveDoubles: 0,
    canRollAgain: false,
    lastDice: null,
    purchasedTileIdThisTurn: null,
    lastDrawnCard: null,
    players,
    properties,
    bank,
    chanceDeck,
    communityChestDeck,
    p2pLoans: [],
    pendingP2POffers: [],
    pendingTrades: [],
    pendingDebts: [],
    nextIdCounter: 1,
    stockHistory: [
      {
        step: 0,
        round: 1,
        price: initialSharePrice,
        reason: 'Market opened',
      },
    ],
    activityLog: [
      {
        id: 0,
        round: 1,
        playerId: null,
        message: `Game started with ${players.length} players. Bank Operating Reserve €${operatingReserve}, Market Backing Pool €${marketBackingPool} (€${initialSharePrice.toFixed(2)}/share).`,
        marketDelta: 0,
        sharePriceAfter: initialSharePrice,
      },
    ],
    gameOverReason: null,
    winnerId: null,
    finalRankings: null,
  };
}
