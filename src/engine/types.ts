export type ColorGroup =
  | 'brown'
  | 'light_blue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'dark_blue';

export type TileType =
  | 'go'
  | 'street'
  | 'station'
  | 'utility'
  | 'tax'
  | 'chance'
  | 'community_chest'
  | 'jail'
  | 'free_parking'
  | 'go_to_jail';

export interface BillConfig {
  denomination: number;
  count: number;
}

export interface BankConfig {
  meta?: {
    name?: string;
    isPlaceholder?: boolean;
    notes?: string;
  };
  currency: {
    code: string;
    symbol: string;
  };
  startingCashPerPlayer: number;
  goSalary: number;
  jailFine: number;
  bills: BillConfig[];
  buildings: {
    houses: number;
    hotels: number;
  };
  stockMarket: {
    bankAnchorShares: number;
    marketBackingRatio: number;
  };
  loans: {
    bankLoanInterestRate: number;
    defaultBankBuybackRate: number;
    allowClassicMortgage: boolean;
  };
}

export interface ColorGroupConfig {
  label: string;
  hex: string;
  tileIds: number[];
}

export interface BaseTileConfig {
  id: number;
  name: string;
  type: TileType;
}

export interface StreetTileConfig extends BaseTileConfig {
  type: 'street';
  colorGroup: ColorGroup;
  price: number;
  houseCost: number;
  rents: [number, number, number, number, number, number];
}

export interface StationTileConfig extends BaseTileConfig {
  type: 'station';
  price: number;
  rents: [number, number, number, number];
}

export interface UtilityTileConfig extends BaseTileConfig {
  type: 'utility';
  price: number;
  diceMultipliers: [number, number];
}

export interface TaxTileConfig extends BaseTileConfig {
  type: 'tax';
  taxAmount: number;
}

export interface SpecialTileConfig extends BaseTileConfig {
  type: 'go' | 'chance' | 'community_chest' | 'jail' | 'free_parking' | 'go_to_jail';
}

export type TileConfig =
  | StreetTileConfig
  | StationTileConfig
  | UtilityTileConfig
  | TaxTileConfig
  | SpecialTileConfig;

export type OwnableTileConfig = StreetTileConfig | StationTileConfig | UtilityTileConfig;

export interface BoardConfig {
  meta?: {
    name?: string;
    isPlaceholder?: boolean;
    notes?: string;
  };
  colorGroups: Record<ColorGroup, ColorGroupConfig>;
  tiles: TileConfig[];
}

export type CardEffect =
  | { type: 'collect'; amount: number }
  | { type: 'pay'; amount: number }
  | { type: 'move_to'; targetTileId: number; collectGoIfPassed: boolean }
  | { type: 'move_relative'; offset: number }
  | { type: 'nearest_station'; rentMultiplier?: number }
  | { type: 'nearest_utility'; rentMultiplierOverride?: number }
  | { type: 'go_to_jail' }
  | { type: 'get_out_of_jail_free' }
  | { type: 'repairs'; perHouse: number; perHotel: number }
  | { type: 'pay_each_player'; amount: number }
  | { type: 'collect_from_each_player'; amount: number };

export interface CardConfig {
  id: string;
  text: string;
  effect: CardEffect;
}

export interface CardsConfig {
  meta?: {
    name?: string;
    isPlaceholder?: boolean;
    notes?: string;
  };
  chance: CardConfig[];
  communityChest: CardConfig[];
}

export type EndTrigger =
  | { type: 'turnLimit'; maxRounds: number }
  | { type: 'timeLimitMinutes'; minutes: number }
  | { type: 'firstBankruptcy' }
  | { type: 'lastPlayerStanding' };

export interface GameRulesConfig {
  allowBuildOnPurchaseTurn: boolean;
  bankBuybackRate: number;
  allowClassicMortgage: boolean;
  endTrigger: EndTrigger;
}

export interface PlayerSetup {
  id: string;
  name: string;
  color: string;
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  cash: number;
  position: number;
  inJail: boolean;
  jailTurns: number;
  getOutOfJailCards: number;
  shares: number;
  bankPrincipalOwed: number;
  bankInterestOwed: number;
  isBankrupt: boolean;
}

export interface PropertyState {
  tileId: number;
  ownerId: string | null;
  /** 0 = unimproved, 1..4 = houses, 5 = hotel */
  buildings: number;
}

export interface BankState {
  initialTotalCashSupply: number;
  operatingReserve: number;
  marketBackingPool: number;
  housesAvailable: number;
  hotelsAvailable: number;
  bankAnchorShares: number;
}

export interface P2PLoan {
  id: string;
  lenderId: string;
  borrowerId: string;
  remainingAmount: number;
}

export interface PendingP2POffer {
  id: string;
  lenderId: string;
  borrowerId: string;
  amount: number;
}

export interface PendingTradeOffer {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offerCash: number;
  requestCash: number;
  offerTileIds: number[];
  requestTileIds: number[];
  offerJailCards: number;
  requestJailCards: number;
}

export interface PendingDebt {
  debtorId: string;
  /** null means owed to the Bank */
  creditorId: string | null;
  amount: number;
  reason: string;
  /** Phase to return to once all queued debts are settled */
  resumePhase: 'PRE_ROLL' | 'POST_ROLL';
}

export interface StockPricePoint {
  step: number;
  round: number;
  price: number;
  reason: string;
}

export interface ActivityLogEntry {
  id: number;
  round: number;
  playerId: string | null;
  message: string;
  marketDelta: number;
  sharePriceAfter: number;
}

export type TurnPhase =
  | 'PRE_ROLL'
  | 'AWAITING_BUY_DECISION'
  | 'POST_ROLL'
  | 'DEBT_RESOLUTION'
  | 'GAME_OVER';

export interface PlayerRanking {
  playerId: string;
  name: string;
  isBankrupt: boolean;
  netWorth: number;
  cash: number;
  shareValue: number;
  propertyValue: number;
  buildingValue: number;
  totalBankDebt: number;
  netP2PBalance: number;
}

export interface DebtRescueSummary {
  debtorId: string;
  debtAmount: number;
  currentCash: number;
  shortfall: number;
  canPayNow: boolean;
  liquidatableShareValue: number;
  maxBankLoanNow: number;
  sellableBuildingValue: number;
  sellableDeedValue: number;
}

export interface GameState {
  config: {
    bank: BankConfig;
    board: BoardConfig;
    cards: CardsConfig;
    rules: GameRulesConfig;
  };
  rngState: number;
  startedAtMs: number;
  stepCount: number;
  round: number;
  currentPlayerIndex: number;
  phase: TurnPhase;
  consecutiveDoubles: number;
  canRollAgain: boolean;
  lastDice: [number, number] | null;
  purchasedTileIdThisTurn: number | null;
  lastDrawnCard: { deck: 'chance' | 'communityChest'; card: CardConfig } | null;
  players: PlayerState[];
  properties: Record<number, PropertyState>;
  bank: BankState;
  chanceDeck: string[];
  communityChestDeck: string[];
  p2pLoans: P2PLoan[];
  pendingP2POffers: PendingP2POffer[];
  pendingTrades: PendingTradeOffer[];
  pendingDebts: PendingDebt[];
  nextIdCounter: number;
  stockHistory: StockPricePoint[];
  activityLog: ActivityLogEntry[];
  gameOverReason: string | null;
  winnerId: string | null;
  finalRankings: PlayerRanking[] | null;
}

export type GameAction =
  | { type: 'ROLL_DICE'; playerId: string }
  | { type: 'PAY_JAIL_FINE'; playerId: string }
  | { type: 'USE_JAIL_CARD'; playerId: string }
  | { type: 'BUY_PROPERTY'; playerId: string }
  | { type: 'DECLINE_PROPERTY'; playerId: string }
  | { type: 'UPGRADE_TILE'; playerId: string; tileId: number; targetLevel: number }
  | { type: 'SELL_BUILDING'; playerId: string; tileId: number; targetLevel: number }
  | { type: 'SELL_DEED_TO_BANK'; playerId: string; tileId: number }
  | { type: 'BUY_SHARES'; playerId: string; euroAmount: number }
  | { type: 'SELL_SHARES'; playerId: string; shares?: number; sellAll?: boolean }
  | { type: 'TAKE_BANK_LOAN'; playerId: string; principal: number }
  | { type: 'REPAY_BANK_LOAN'; playerId: string; amount: number }
  | { type: 'OFFER_P2P_LOAN'; lenderId: string; borrowerId: string; amount: number }
  | { type: 'RESPOND_P2P_LOAN'; playerId: string; offerId: string; accept: boolean }
  | { type: 'REPAY_P2P_LOAN'; playerId: string; loanId: string; amount: number }
  | {
      type: 'OFFER_TRADE';
      fromPlayerId: string;
      toPlayerId: string;
      offerCash: number;
      requestCash: number;
      offerTileIds: number[];
      requestTileIds: number[];
      offerJailCards?: number;
      requestJailCards?: number;
    }
  | { type: 'RESPOND_TRADE'; playerId: string; tradeId: string; accept: boolean }
  | { type: 'PAY_DEBT'; playerId: string }
  | { type: 'DECLARE_BANKRUPTCY'; playerId: string }
  | { type: 'END_TURN'; playerId: string }
  | { type: 'CHECK_TIME_LIMIT'; nowMs: number };

export interface ActionOptions {
  /** Optional deterministic dice override for automated testing only */
  forcedDice?: [number, number];
  /** Optional current wall-clock timestamp (ms) for time-limit trigger checks */
  nowMs?: number;
}

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };
