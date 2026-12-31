import type { Piece, PlayerColor } from './pieces';
import type { GameData } from '../data/schema';

export type EndTrigger =
  | { type: 'turnLimit'; rounds: number }
  | { type: 'timeLimitMinutes'; minutes: number }
  | { type: 'firstBankruptcy' }
  | { type: 'lastPlayerStanding' };

export interface Settings {
  endTrigger: EndTrigger;
  /** Share of a deed's price the Bank pays when buying it back, 0 to 0.5. */
  bankBuybackRate: number;
  allowBuildOnPurchaseTurn: boolean;
  /** Not built: Bank loans and deed sell-back replace mortgages. */
  allowClassicMortgage: false;
}

export interface Player {
  id: string;
  name: string;
  piece: Piece;
  color: PlayerColor;
  cash: number;
  /** Index into board.tiles. */
  position: number;
  shares: number;
  bankPrincipalOwed: number;
  bankInterestOwed: number;
  inJail: boolean;
  /** Rolls without doubles in jail, in the current turn. */
  failedJailRolls: number;
  /** Ids of the Get Out of Jail Free cards this player holds. */
  jailCards: string[];
  /** Out of the game, either by going bankrupt or because the host removed them. */
  bankrupt: boolean;
  /** Out because they left and the host removed them. */
  removed: boolean;
}

export interface Bank {
  operatingReserve: number;
  marketBackingPool: number;
  anchorShares: number;
  /** Money printed because the Bank could not cover a GO payment. */
  emergencyIssued: number;
  houses: number;
  hotels: number;
}

export interface Holding {
  ownerId: string | null;
  /** 0 = empty, 1-4 = houses, 5 = hotel. */
  level: number;
  /** Turn on which the current owner got it. */
  acquiredOnTurn: number | null;
}

export interface P2PLoan {
  id: string;
  lenderId: string;
  borrowerId: string;
  remainingAmount: number;
  /** Property the lender gets if the borrower goes bankrupt. It cannot be sold or traded until the loan is repaid. */
  collateralTileId: string | null;
}

export interface TradeSide {
  cash: number;
  tileIds: string[];
  jailCards: number;
}

export type Offer = { id: string; fromId: string; toId: string } & (
  | { kind: 'loan'; lenderId: string; borrowerId: string; amount: number; collateralTileId: string | null }
  | { kind: 'trade'; give: TradeSide; get: TradeSide }
);

export interface Debt {
  debtorId: string;
  /** null means the Bank. */
  creditorId: string | null;
  amount: number;
  /** What it is for, such as "Income Tax" or "rent for Paris". */
  reason: string;
}

/** Something that happened, written for players. */
export interface LogEntry {
  id: number;
  round: number;
  /** Who did it. Null when it was nobody in particular. */
  playerId: string | null;
  /** Such as "Anna built Paris up to a hotel for €1,000". */
  text: string;
  /** How far this moved the share price. 0 if it was less than a cent. */
  priceChange: number;
}

/** What the game is waiting for. Building goes on in every phase except the last. */
export type Phase =
  /** The current player may trade, borrow, and roll or end the turn. */
  | { type: 'turn' }
  | { type: 'buyDecision'; tileId: string }
  /** The Bank asks everyone to join its auction. The players in `waiting` answer in any order. */
  | { type: 'auctionInvite'; tileId: string; startPrice: number; waiting: string[]; joined: string[] }
  /** bidders[0] bids or passes next. The first bid is at least `startPrice`. */
  | {
    type: 'auction'; tileId: string; bidders: string[]; highBid: number; highBidderId: string | null; startPrice: number;
    /** Held by the Bank itself, not because a player declined the property. */
    byBank: boolean;
  }
  /** The debtor of debts[0] must raise cash and pay, or go bankrupt. */
  | { type: 'debt' }
  | { type: 'gameOver'; winnerIds: string[] };

/** Plain JSON, so it can be saved, sent and compared. */
export interface GameState {
  settings: Settings;
  randomSeed: number;
  startedAt: number;
  startingSupply: number;
  players: Player[];
  currentPlayerId: string;
  /** Counts every turn from 1. */
  turnNumber: number;
  /** Counts full rounds from 1. */
  round: number;
  /** True while the current player still has to roll. */
  mustRoll: boolean;
  doublesInARow: number;
  lastRoll: [number, number] | null;
  /** Every throw since the player last rolled. A card can add a second one. */
  rolls: [number, number][];
  /** Goes up with every throw, so a screen can tell when the dice were thrown. */
  rollCount: number;
  lastCardId: string | null;
  phase: Phase;
  debts: Debt[];
  /** True from the moment the current player leaves jail until the turn ends. They move on their next turn. */
  leftJail: boolean;
  bank: Bank;
  holdings: Record<string, Holding>;
  decks: { chance: string[]; communityChest: string[] };
  p2pLoans: P2PLoan[];
  offers: Offer[];
  nextId: number;
  /** Share price at the start and after every turn. */
  priceHistory: number[];
  /** The latest things that happened, newest last. */
  log: LogEntry[];
}

/** The fixed board data together with the changing state. */
export interface Game {
  data: GameData;
  state: GameState;
}

export type Action = { playerId: string } & (
  | { type: 'rollDice' }
  | { type: 'payJailFine' }
  | { type: 'useJailCard' }
  | { type: 'endTurn' }
  | { type: 'buyProperty' }
  | { type: 'declineProperty' }
  | { type: 'bid'; amount: number }
  | { type: 'passBid' }
  | { type: 'joinAuction' }
  | { type: 'skipAuction' }
  | { type: 'build'; tileId: string; levels: number }
  | { type: 'sellBuildings'; tileId: string; levels: number }
  | { type: 'sellDeed'; tileId: string }
  | { type: 'buyShares'; amount: number }
  | { type: 'sellShares'; shares: number | 'all' }
  | { type: 'borrow'; amount: number }
  | { type: 'repayBank'; amount: number }
  | { type: 'repayPlayer'; loanId: string; amount: number }
  | { type: 'offerLoan'; lenderId: string; borrowerId: string; amount: number; collateralTileId: string | null }
  | { type: 'offerTrade'; toId: string; give: TradeSide; get: TradeSide }
  | { type: 'acceptOffer'; offerId: string }
  | { type: 'cancelOffer'; offerId: string }
  | { type: 'payDebt' }
  | { type: 'declareBankruptcy' }
);

/** An action the rules do not allow. The message is written for players. */
export class RuleError extends Error {
  override name = 'RuleError';
}
