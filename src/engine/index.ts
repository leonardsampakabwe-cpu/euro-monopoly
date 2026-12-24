import type { GameData } from '../data/schema';
import { borrow, buyShares, repayBank, repayPlayer, sellShares } from './bank';
import {
  bid, buyProperty, currentPlayer, declareBankruptcy, declineProperty, nextTurn, passBid, payDebt, payJailFine, removePlayer,
  rollDice, useJailCard,
} from './flow';
import { MAX_PLAYERS, MIN_PLAYERS, openingMoney } from './money';
import { acceptOffer, addOffer, cancelOffer } from './offers';
import { assignColors, assignPieces, type Piece, type PlayerColor } from './pieces';
import { build, sellBuildings, sellDeed } from './property';
import { isProperty, playerById, sharePrice } from './queries';
import { shuffle } from './random';
import { RuleError, type Action, type Game, type GameState, type Settings } from './types';

export * from './types';
export * from './queries';
export { euro, MAX_PLAYERS, MIN_PLAYERS, openingMoney } from './money';
export { describeSide } from './offers';
export { rescueOptions, type RescueOptions } from './rescue';
export { cardById, MAX_JAIL_ROLLS } from './flow';
export { assignColors, assignPieces, PIECES, PLAYER_COLORS, upgradeState, type Piece, type PlayerColor } from './pieces';

export const ANCHOR_SHARES = 100;
export const MAX_BUYBACK_RATE = 0.5;

export const DEFAULT_SETTINGS: Settings = {
  endTrigger: { type: 'turnLimit', rounds: 30 },
  bankBuybackRate: 0.5,
  allowBuildOnPurchaseTurn: true,
  allowClassicMortgage: false,
};

export interface NewGame {
  /** Players without a piece or color get a free one. */
  players: { id: string; name: string; piece?: Piece | null; color?: PlayerColor | null }[];
  settings?: Partial<Settings>;
  /** Any whole number. The same seed and actions always give the same game. */
  seed: number;
  /** Current time in milliseconds. */
  now: number;
}

function requireSettings({ endTrigger, bankBuybackRate }: Settings): void {
  if (!(bankBuybackRate >= 0 && bankBuybackRate <= MAX_BUYBACK_RATE)) {
    throw new RuleError('The buyback rate must be between 0% and 50%.');
  }
  const limit =
    endTrigger.type === 'turnLimit' ? endTrigger.rounds
    : endTrigger.type === 'timeLimitMinutes' ? endTrigger.minutes
    : 1;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RuleError('The game limit must be a whole number of at least 1.');
}

export function createGame(data: GameData, options: NewGame): Game {
  const { players, seed, now } = options;
  const settings: Settings = { ...DEFAULT_SETTINGS, ...options.settings };
  requireSettings(settings);
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new RuleError(`The game needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  }
  if (new Set(players.map((player) => player.id)).size !== players.length) throw new RuleError('Two players have the same id.');

  const pieces = assignPieces(players.map((player) => player.piece));
  const colors = assignColors(players.map((player) => player.color));
  const { supply, operatingReserve, marketBackingPool } = openingMoney(data.bank, players.length);
  const random = { randomSeed: seed | 0 };
  const decks = {
    chance: shuffle(random, data.cards.chance.map((card) => card.id)),
    communityChest: shuffle(random, data.cards.communityChest.map((card) => card.id)),
  };
  const state: GameState = {
    settings,
    randomSeed: random.randomSeed,
    startedAt: now,
    startingSupply: supply,
    players: players.map(({ id, name }, index) => ({
      id, name, piece: pieces[index]!, color: colors[index]!, cash: data.bank.startingCash, position: 0, shares: 0,
      bankPrincipalOwed: 0, bankInterestOwed: 0, inJail: false, failedJailRolls: 0, jailCards: [], bankrupt: false, removed: false,
    })),
    currentPlayerId: players[0]!.id,
    turnNumber: 1,
    round: 1,
    mustRoll: true,
    doublesInARow: 0,
    lastRoll: null,
    rolls: [],
    rollCount: 0,
    lastCardId: null,
    phase: { type: 'turn' },
    debts: [],
    moveAfterDebts: null,
    bank: {
      operatingReserve,
      marketBackingPool,
      anchorShares: ANCHOR_SHARES,
      emergencyIssued: 0,
      houses: data.bank.houses,
      hotels: data.bank.hotels,
    },
    holdings: Object.fromEntries(
      data.board.tiles.filter(isProperty).map((tile) => [tile.id, { ownerId: null, level: 0, acquiredOnTurn: null }]),
    ),
    decks,
    p2pLoans: [],
    offers: [],
    nextId: 1,
    priceHistory: [],
    log: [],
  };
  state.priceHistory.push(sharePrice(state));
  return { data, state };
}

/**
 * Applies one action and returns the new game. The game passed in is never changed.
 * Throws RuleError if the rules do not allow the action.
 */
export function applyAction(game: Game, action: Action, now: number): Game {
  const next: Game = { data: game.data, state: structuredClone(game.state) };
  perform(next, action, now);
  return next;
}

/** Takes a player who left out of the game. Not a player action: the server decides who may do this. */
export function withoutPlayer(game: Game, playerId: string, now: number): Game {
  const next: Game = { data: game.data, state: structuredClone(game.state) };
  removePlayer(next, playerById(next.state, playerId), now);
  return next;
}

function perform(game: Game, action: Action, now: number): void {
  const { state } = game;
  const { phase } = state;
  const player = playerById(state, action.playerId);
  if (phase.type === 'gameOver') throw new RuleError('The game is over.');
  if (player.bankrupt) throw new RuleError('You are bankrupt.');

  const isCurrent = player === currentPlayer(state);
  const inDebt = phase.type === 'debt' && state.debts[0]!.debtorId === player.id;
  const ownTurn = isCurrent && (phase.type === 'turn' || phase.type === 'buyDecision');

  const allow = (allowed: boolean, message: string) => {
    if (!allowed) throw new RuleError(message);
  };
  const duringTurn = () => allow(isCurrent && phase.type === 'turn', 'You cannot do that right now.');
  const duringOwnTurn = () => allow(ownTurn, 'You can only do that on your own turn.');
  const whenRaisingCash = () => allow(ownTurn || inDebt, 'You can only do that on your own turn or when you owe money.');
  const outsideAuction = () => allow(phase.type !== 'auction', 'Deals have to wait until the auction is over.');

  switch (action.type) {
    case 'rollDice':
      duringTurn();
      allow(state.mustRoll, 'You have already rolled.');
      return rollDice(game);
    case 'payJailFine':
      duringTurn();
      return payJailFine(game, player);
    case 'useJailCard':
      duringTurn();
      return useJailCard(game, player);
    case 'endTurn':
      duringTurn();
      allow(!state.mustRoll, 'You still have to roll.');
      return nextTurn(game, now);
    // Does not wait for anyone's turn.
    case 'build':
      return build(game, player, action.tileId, action.levels);

    case 'buyProperty':
    case 'declineProperty':
      if (!isCurrent || phase.type !== 'buyDecision') throw new RuleError('There is no property for you to buy.');
      if (action.type === 'buyProperty') return buyProperty(game, player, phase.tileId);
      return declineProperty(game, player, phase.tileId);
    case 'bid':
    case 'passBid':
      allow(phase.type === 'auction' && phase.bidders[0] === player.id, 'It is not your turn to bid.');
      return action.type === 'bid' ? bid(game, player, action.amount) : passBid(game);

    case 'buyShares':
      duringOwnTurn();
      return buyShares(state, player, action.amount);
    case 'repayBank':
      duringOwnTurn();
      return repayBank(state, player, action.amount);
    case 'repayPlayer':
      duringOwnTurn();
      return repayPlayer(state, player, action.loanId, action.amount);

    case 'sellShares':
      whenRaisingCash();
      return sellShares(state, player, action.shares);
    case 'borrow':
      whenRaisingCash();
      return borrow(game, player, action.amount);
    case 'sellBuildings':
      whenRaisingCash();
      return sellBuildings(game, player, action.tileId, action.levels);
    case 'sellDeed':
      whenRaisingCash();
      return sellDeed(game, player, action.tileId);

    case 'offerLoan': {
      outsideAuction();
      const { lenderId, borrowerId, amount, collateralTileId } = action;
      allow(player.id === lenderId || player.id === borrowerId, 'You can only offer loans you are part of.');
      const toId = player.id === lenderId ? borrowerId : lenderId;
      return addOffer(game, { kind: 'loan', fromId: player.id, toId, lenderId, borrowerId, amount, collateralTileId });
    }
    case 'offerTrade':
      outsideAuction();
      return addOffer(game, { kind: 'trade', fromId: player.id, toId: action.toId, give: action.give, get: action.get });
    case 'acceptOffer':
      outsideAuction();
      return acceptOffer(game, player, action.offerId);
    case 'cancelOffer':
      return cancelOffer(state, player, action.offerId);

    case 'payDebt':
      allow(inDebt, 'You do not owe anything right now.');
      return payDebt(game, player);
    case 'declareBankruptcy':
      allow(inDebt, 'You do not owe anything right now.');
      return declareBankruptcy(game, player, now);
  }
}
