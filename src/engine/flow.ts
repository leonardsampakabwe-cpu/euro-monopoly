import type { Card } from '../data/schema';
import { bankPays, payBank, payGoSalary, receiveIncome, requireCash, requireWhole, sellShares } from './bank';
import { record } from './log';
import { euro } from './money';
import { removeBuildings } from './property';
import {
  activePlayers, auctionsAllowed, holdingOf, HOTEL_LEVEL, isProperty, lowestBid, playerById, propertiesOf, propertyById, rentFor, sharePrice,
  shareValue, standings, type RentModifiers,
} from './queries';
import { randomInt, rollTwoDice } from './random';
import { rescueOptions } from './rescue';
import { RuleError, type Game, type GameState, type Player } from './types';

/** Chances to roll doubles in one turn in jail. Without doubles, the player then has to pay. */
export const MAX_JAIL_ROLLS = 3;

export function currentPlayer(state: GameState): Player {
  return playerById(state, state.currentPlayerId);
}

// Debts

function owe(state: GameState, debtor: Player, creditorId: string | null, amount: number, reason: string): void {
  if (amount > 0) state.debts.push({ debtorId: debtor.id, creditorId, amount, reason });
}

/** Pays every debt that can be paid. Stops at the first player who is short of cash. */
export function settleDebts(game: Game): void {
  const { state } = game;
  /** The first debt may be one the player is already raising cash for. */
  let isNew = state.phase.type !== 'debt';
  for (let debt = state.debts[0]; debt; debt = state.debts[0]) {
    const debtor = playerById(state, debt.debtorId);
    const creditor = debt.creditorId === null ? null : playerById(state, debt.creditorId);
    const what = `${euro(debt.amount)} (${debt.reason})`;
    if (debtor.cash < debt.amount) {
      if (isNew) record(state, debtor.id, `${debtor.name} owes ${creditor?.name ?? 'the Bank'} ${what} and has only ${euro(debtor.cash)}`);
      state.phase = { type: 'debt' };
      return;
    }
    if (creditor) {
      debtor.cash -= debt.amount;
      creditor.cash += debt.amount;
      record(state, debtor.id, `${debtor.name} paid ${creditor.name} ${what}`);
    } else {
      payBank(state, debtor, debt.amount, `${debtor.name} paid ${what}`);
    }
    state.debts.shift();
    isNew = true;
  }
  if (state.phase.type === 'debt') state.phase = { type: 'turn' };
}

export function payDebt(game: Game, player: Player): void {
  requireCash(player, game.state.debts[0]!.amount);
  settleDebts(game);
}

// Movement and landing

function goToJail({ data, state }: Game): void {
  const player = currentPlayer(state);
  player.position = data.board.tiles.findIndex((tile) => tile.type === 'jail');
  player.inJail = true;
  player.failedJailRolls = 0;
  state.mustRoll = false;
  record(state, player.id, `${player.name} went to jail`);
}

/** `how` goes before the name of the tile in the history, such as "landed on". */
function moveForward(game: Game, spaces: number, how: string, modifiers?: RentModifiers): void {
  const player = currentPlayer(game.state);
  const { tiles } = game.data.board;
  const passesGo = player.position + spaces >= tiles.length;
  player.position = (player.position + spaces) % tiles.length;
  record(game.state, player.id, `${player.name} ${how} ${tiles[player.position]!.name}`);
  if (passesGo) payGoSalary(game, player);
  land(game, modifiers);
}

/** Moves forward to the next tile that matches. */
function moveToNext(game: Game, how: string, matches: (tileIndex: number) => boolean, modifiers?: RentModifiers): void {
  const size = game.data.board.tiles.length;
  const { position } = currentPlayer(game.state);
  for (let spaces = 1; spaces <= size; spaces++) {
    if (matches((position + spaces) % size)) return moveForward(game, spaces, how, modifiers);
  }
}

function land(game: Game, modifiers: RentModifiers = {}): void {
  const { data, state } = game;
  const player = currentPlayer(state);
  const tile = data.board.tiles[player.position]!;
  if (isProperty(tile)) {
    const { ownerId } = holdingOf(state, tile.id);
    if (ownerId === null) {
      state.phase = { type: 'buyDecision', tileId: tile.id };
    } else if (ownerId !== player.id) {
      const [first, second] = state.lastRoll ?? [0, 0];
      owe(state, player, ownerId, rentFor(game, tile, first + second, modifiers), `rent for ${tile.name}`);
    }
  } else if (tile.type === 'tax') {
    owe(state, player, null, tile.amount, tile.name);
  } else if (tile.type === 'goToJail') {
    goToJail(game);
  } else if (tile.type === 'card') {
    drawCard(game, tile.deck);
    return;
  }
  settleDebts(game);
}

// Cards

export function cardById({ data }: Game, cardId: string): Card {
  return [...data.cards.chance, ...data.cards.communityChest].find((card) => card.id === cardId)!;
}

function returnJailCard({ data, state }: Game, cardId: string): void {
  const deck = data.cards.chance.some((card) => card.id === cardId) ? 'chance' : 'communityChest';
  state.decks[deck].push(cardId);
}

function drawCard(game: Game, deckName: 'chance' | 'communityChest'): void {
  const { data, state } = game;
  const player = currentPlayer(state);
  const deck = state.decks[deckName];
  const cardId = deck.shift();
  // Every card in the deck could be a jail card that players are holding.
  if (cardId === undefined) return;
  const { effect, text } = cardById(game, cardId);
  const { tiles } = data.board;
  state.lastCardId = cardId;
  if (effect.type === 'getOutOfJail') player.jailCards.push(cardId);
  else deck.push(cardId);
  record(state, player.id, `${player.name} drew ${tiles[player.position]!.name}: ${text}`);

  const others = activePlayers(state).filter((other) => other !== player);
  switch (effect.type) {
    case 'moveTo':
      return moveToNext(game, 'moved to', (index) => tiles[index]!.id === effect.tileId);
    case 'moveToNearestStation':
      return moveToNext(game, 'moved to', (index) => tiles[index]!.type === 'station', { stationMultiplier: effect.rentMultiplier });
    case 'moveToNearestUtility': {
      const roll = rollTwoDice(state);
      recordRoll(state, roll);
      return moveToNext(
        game, `rolled ${roll[0]} and ${roll[1]} and moved to`, (index) => tiles[index]!.type === 'utility',
        { utilityMultiplier: effect.diceMultiplier },
      );
    }
    case 'moveBy':
      if (effect.spaces > 0) return moveForward(game, effect.spaces, 'moved to');
      player.position = (((player.position + effect.spaces) % tiles.length) + tiles.length) % tiles.length;
      record(state, player.id, `${player.name} moved back to ${tiles[player.position]!.name}`);
      return land(game);
    case 'goToJail':
      goToJail(game);
      break;
    case 'collect':
      bankPays(state, player, effect.amount, (paid) => `${player.name} got ${paid} from the Bank`);
      break;
    case 'pay':
      owe(state, player, null, effect.amount, 'a card');
      break;
    case 'collectFromEachPlayer':
      for (const other of others) owe(state, other, player.id, effect.amount, 'a card');
      break;
    case 'payEachPlayer':
      for (const other of others) owe(state, player, other.id, effect.amount, 'a card');
      break;
    case 'repairs': {
      const levels = propertiesOf(game, player.id).map((tile) => holdingOf(state, tile.id).level);
      const cost = levels.reduce(
        (sum, level) => sum + (level === HOTEL_LEVEL ? effect.perHotel : level * effect.perHouse), 0,
      );
      owe(state, player, null, cost, 'repairs');
      break;
    }
    case 'getOutOfJail':
      break;
  }
  settleDebts(game);
}

// Dice and jail

function recordRoll(state: GameState, roll: [number, number]): void {
  state.lastRoll = roll;
  state.rolls.push(roll);
  state.rollCount += 1;
}

export function rollDice(game: Game): void {
  const { data, state } = game;
  const player = currentPlayer(state);
  const roll = rollTwoDice(state);
  const total = roll[0] + roll[1];
  const isDouble = roll[0] === roll[1];
  const rolled = `rolled ${roll[0]} and ${roll[1]}`;
  state.rolls = [];
  recordRoll(state, roll);
  state.lastCardId = null;
  state.mustRoll = false;

  if (player.inJail) {
    if (!isDouble) {
      player.failedJailRolls += 1;
      state.mustRoll = player.failedJailRolls < MAX_JAIL_ROLLS;
      record(state, player.id, `${player.name} ${rolled} and ${state.mustRoll ? 'stays in jail' : 'has to pay to leave jail'}`);
      if (state.mustRoll) return;
      owe(state, player, null, data.bank.jailFine, 'the jail fine');
    } else {
      record(state, player.id, `${player.name} ${rolled} and left jail`);
    }
    leaveJail(state, player);
    settleDebts(game);
    return;
  }

  state.doublesInARow = isDouble ? state.doublesInARow + 1 : 0;
  if (state.doublesInARow === 3) {
    record(state, player.id, `${player.name} ${rolled}, the third doubles in a row`);
    return goToJail(game);
  }
  // Doubles do not move the piece. The player rolls again from the same tile.
  if (isDouble) {
    state.mustRoll = true;
    record(state, player.id, `${player.name} ${rolled}, stays and rolls again`);
    return;
  }
  moveForward(game, total, `${rolled} and landed on`);
}

/** Opens the door, however the player got out. They stay on the jail tile, and move on their next turn. */
function leaveJail(state: GameState, player: Player): void {
  player.inJail = false;
  player.failedJailRolls = 0;
  state.leftJail = true;
  state.mustRoll = false;
}

function requireJailBeforeRoll(state: GameState, player: Player): void {
  if (!player.inJail || !state.mustRoll) throw new RuleError('You can only do that in jail, before you roll.');
}

export function payJailFine({ data, state }: Game, player: Player): void {
  requireJailBeforeRoll(state, player);
  payBank(state, player, data.bank.jailFine, `${player.name} paid ${euro(data.bank.jailFine)} (the jail fine)`);
  // The dice on the board did not open the door.
  state.lastRoll = null;
  leaveJail(state, player);
}

export function useJailCard(game: Game, player: Player): void {
  requireJailBeforeRoll(game.state, player);
  const cardId = player.jailCards.shift();
  if (cardId === undefined) throw new RuleError('You do not have a Get Out of Jail Free card.');
  returnJailCard(game, cardId);
  game.state.lastRoll = null;
  leaveJail(game.state, player);
  record(game.state, player.id, `${player.name} used a card to leave jail`);
}

// Buying and auctions

function giveProperty(state: GameState, player: Player, tileId: string): void {
  state.holdings[tileId] = { ownerId: player.id, level: 0, acquiredOnTurn: state.turnNumber };
}

export function buyProperty(game: Game, player: Player, tileId: string): void {
  const tile = propertyById(game, tileId);
  payBank(game.state, player, tile.price, `${player.name} bought ${tile.name} for ${euro(tile.price)}`);
  giveProperty(game.state, player, tileId);
  game.state.phase = { type: 'turn' };
}

export function declineProperty(game: Game, player: Player, tileId: string): void {
  const { state } = game;
  const { name } = propertyById(game, tileId);
  record(state, player.id, auctionsAllowed(state) ? `${player.name} sent ${name} to auction` : `${player.name} did not buy ${name}`);
  startAuction(game, tileId);
}

/** The property goes to auction, or stays with the Bank if auctions are not allowed. */
function startAuction(game: Game, tileId: string): void {
  const { state } = game;
  if (!auctionsAllowed(state)) {
    state.phase = { type: 'turn' };
    return;
  }
  // Bidding goes round the table, starting with the player after the one who declined and leaving that one out.
  const [, ...bidders] = roundTheTable(state);
  state.phase = { type: 'auction', tileId, bidders, highBid: 0, highBidderId: null, startPrice: 1, byBank: false };
  advanceAuction(game);
}

/** The players in the game, starting with the one whose turn it is. */
function roundTheTable(state: GameState): string[] {
  const ids = activePlayers(state).map((player) => player.id);
  const from = ids.indexOf(state.currentPlayerId);
  return [...ids.slice(from), ...ids.slice(0, from)];
}

/** Later in the game, the Bank sometimes offers a property that nobody owns, at the start of a round. */
function maybeInviteToAuction(game: Game, now: number): void {
  const { data, state } = game;
  const { fromRound, chancePercent, startPricePercent } = data.bank.bankAuctions;
  const { endTrigger } = state.settings;
  // A short game would be over before that round, so there it starts after a third of the game.
  const thirdIsOver = endTrigger.type === 'turnLimit' ? state.round > endTrigger.rounds / 3
    : endTrigger.type === 'timeLimitMinutes' && now - state.startedAt > endTrigger.minutes * 20_000;
  if (state.round < fromRound && !thirdIsOver) return;

  const startPriceOf = (price: number) => Math.ceil((price * startPricePercent) / 100);
  // Nobody can be alone in an auction, so at least two players must have the money for it.
  const offers = data.board.tiles.filter(isProperty).filter((tile) => holdingOf(state, tile.id).ownerId === null
    && activePlayers(state).filter((player) => player.cash >= startPriceOf(tile.price)).length > 1);
  if (offers.length === 0 || randomInt(state, 100) >= chancePercent) return;
  const tile = offers[randomInt(state, offers.length)]!;
  const startPrice = startPriceOf(tile.price);
  state.phase = { type: 'auctionInvite', tileId: tile.id, startPrice, waiting: roundTheTable(state), joined: [] };
  record(state, null, `The Bank offers ${tile.name} at auction, starting at ${euro(startPrice)}`);
}

export function answerInvite(game: Game, player: Player, joins: boolean): void {
  const { state } = game;
  const invite = state.phase;
  if (invite.type !== 'auctionInvite' || !invite.waiting.includes(player.id)) throw new RuleError('There is no auction for you to join.');
  if (joins && player.cash < invite.startPrice) {
    throw new RuleError(`You need ${euro(invite.startPrice)} in cash to join. You can borrow or sell shares first.`);
  }
  invite.waiting = invite.waiting.filter((id) => id !== player.id);
  if (joins) invite.joined.push(player.id);
  record(state, player.id, `${player.name} ${joins ? 'joined' : 'skipped'} the auction`);
  advanceInvite(game);
}

/** Starts the auction when everyone has answered, or calls it off as soon as fewer than two players can be in it. */
function advanceInvite(game: Game): void {
  const { state } = game;
  const invite = state.phase;
  if (invite.type !== 'auctionInvite') return;
  const { tileId, startPrice, waiting, joined } = invite;
  if (joined.length + waiting.length < 2) return callOff(game, tileId);
  if (waiting.length > 0) return;
  const bidders = roundTheTable(state).filter((id) => joined.includes(id));
  state.phase = { type: 'auction', tileId, bidders, highBid: 0, highBidderId: null, startPrice, byBank: true };
  advanceAuction(game);
}

function callOff(game: Game, tileId: string): void {
  record(game.state, null, `Too few players for an auction, so ${propertyById(game, tileId).name} stays with the Bank`);
  game.state.phase = { type: 'turn' };
}

/** Skips players who cannot afford the next bid, and closes the auction when it is decided. */
function advanceAuction(game: Game): void {
  const { state } = game;
  const auction = state.phase;
  if (auction.type !== 'auction') return;
  const { bidders, highBid, highBidderId, tileId, byBank } = auction;
  const tile = propertyById(game, tileId);
  while (bidders[0] && bidders[0] !== highBidderId && playerById(state, bidders[0]).cash < lowestBid(auction)) bidders.shift();

  if (byBank && highBidderId === null && bidders.length < 2) {
    callOff(game, tileId);
  } else if (bidders[0] === undefined) {
    record(state, null, `Nobody wanted ${tile.name} at auction`);
    state.phase = { type: 'turn' };
  } else if (bidders[0] === highBidderId) {
    const winner = playerById(state, highBidderId);
    payBank(state, winner, highBid, `${winner.name} won ${tile.name} at auction for ${euro(highBid)}`);
    giveProperty(state, winner, tileId);
    state.phase = { type: 'turn' };
  }
}

export function bid(game: Game, player: Player, amount: number): void {
  const auction = game.state.phase;
  if (auction.type !== 'auction') return;
  requireWhole(amount, 'The bid');
  requireCash(player, amount);
  if (amount < lowestBid(auction)) {
    throw new RuleError(`The bid must be ${auction.highBidderId ? `higher than ${euro(auction.highBid)}` : `at least ${euro(auction.startPrice)}`}.`);
  }
  auction.highBid = amount;
  auction.highBidderId = player.id;
  auction.bidders.push(auction.bidders.shift()!);
  advanceAuction(game);
}

export function passBid(game: Game): void {
  if (game.state.phase.type !== 'auction') return;
  game.state.phase.bidders.shift();
  advanceAuction(game);
}

// Bankruptcy, turns and the end of the game

export function declareBankruptcy(game: Game, player: Player, now: number): void {
  const { state } = game;
  const { amount, creditorId } = state.debts[0]!;
  const { mostCash } = rescueOptions(game, player.id);
  if (mostCash >= amount) throw new RuleError(`You can still raise the money: up to ${euro(mostCash)} for a debt of ${euro(amount)}.`);

  closeAccounts(game, player, creditorId, `${player.name} went bankrupt`);
  if (activePlayers(state).length === 1 || state.settings.endTrigger.type === 'firstBankruptcy') finishGame(game);
  else if (player.id === state.currentPlayerId) nextTurn(game, now);
  else settleDebts(game);
}

/**
 * Takes a player who left out of the game, whatever is going on. They are treated as bankrupt, but this
 * does not count as the first bankruptcy, so the game goes on while two or more players are left.
 */
export function removePlayer(game: Game, player: Player, now: number): void {
  const { state } = game;
  const { phase } = state;
  if (phase.type === 'gameOver') throw new RuleError('The game is over.');
  if (player.bankrupt) throw new RuleError(`${player.name} is already out of the game.`);

  const debt = state.debts.find((candidate) => candidate.debtorId === player.id);
  closeAccounts(game, player, debt?.creditorId ?? null, `${player.name} left the game`);
  player.removed = true;

  if (activePlayers(state).length === 1) {
    finishGame(game);
  } else if (player.id === state.currentPlayerId) {
    nextTurn(game, now);
  } else if (phase.type === 'auctionInvite') {
    phase.waiting = phase.waiting.filter((id) => id !== player.id);
    phase.joined = phase.joined.filter((id) => id !== player.id);
    advanceInvite(game);
  } else if (phase.type === 'auction') {
    // Without the highest bidder there is no valid bid left, so the others get a new chance. With two players left the auction stops.
    const noBidLeft = phase.highBidderId === player.id;
    if (!phase.byBank && (noBidLeft || !auctionsAllowed(state))) return startAuction(game, phase.tileId);
    if (noBidLeft) Object.assign(phase, { highBid: 0, highBidderId: null });
    phase.bidders = phase.bidders.filter((id) => id !== player.id);
    advanceAuction(game);
  } else {
    settleDebts(game);
  }
}

/** Sells what can be sold, then hands everything to the player who was owed, or to the Bank (null). */
function closeAccounts(game: Game, player: Player, creditorId: string | null, why: string): void {
  const { state } = game;
  if (shareValue(state, player.shares) > 0) sellShares(state, player, 'all');
  player.shares = 0;
  for (const tile of propertiesOf(game, player.id)) {
    const { level } = holdingOf(state, tile.id);
    if (tile.type === 'street' && level > 0) removeBuildings(game, player, tile, level);
  }

  // Lenders take the property they were promised, then what the player owes is written off.
  for (const loan of state.p2pLoans) {
    if (loan.borrowerId !== player.id || loan.collateralTileId === null) continue;
    const lender = playerById(state, loan.lenderId);
    giveProperty(state, lender, loan.collateralTileId);
    record(state, lender.id, `${lender.name} got ${propertyById(game, loan.collateralTileId).name}, the guarantee for a loan`);
  }
  state.p2pLoans = state.p2pLoans.filter((loan) => loan.borrowerId !== player.id);
  player.bankPrincipalOwed = 0;
  player.bankInterestOwed = 0;

  const { cash } = player;
  player.cash = 0;
  if (creditorId === null) {
    receiveIncome(state, player, cash, why);
    for (const tile of propertiesOf(game, player.id)) {
      state.holdings[tile.id] = { ownerId: null, level: 0, acquiredOnTurn: null };
    }
    for (const cardId of player.jailCards) returnJailCard(game, cardId);
    state.p2pLoans = state.p2pLoans.filter((loan) => loan.lenderId !== player.id);
  } else {
    const creditor = playerById(state, creditorId);
    record(state, player.id, `${why}, and ${creditor.name} got what was left`);
    creditor.cash += cash;
    for (const tile of propertiesOf(game, player.id)) giveProperty(state, creditor, tile.id);
    creditor.jailCards.push(...player.jailCards);
    for (const loan of state.p2pLoans) if (loan.lenderId === player.id) loan.lenderId = creditorId;
    state.p2pLoans = state.p2pLoans.filter((loan) => loan.lenderId !== loan.borrowerId);
  }
  player.jailCards = [];
  player.bankrupt = true;
  state.offers = state.offers.filter((offer) => offer.fromId !== player.id && offer.toId !== player.id);
  state.debts = state.debts.filter((debt) => debt.debtorId !== player.id && debt.creditorId !== player.id);
}

function finishGame(game: Game): void {
  const { state } = game;
  state.debts = [];
  state.offers = [];
  state.mustRoll = false;
  state.priceHistory.push(sharePrice(state));
  const winners = standings(game).filter((entry) => entry.rank === 1);
  state.phase = { type: 'gameOver', winnerIds: winners.map((entry) => entry.playerId) };
}

export function nextTurn(game: Game, now: number): void {
  const { state } = game;
  const order = state.players;
  const from = order.findIndex((player) => player.id === state.currentPlayerId);
  const later = order.slice(from + 1).find((player) => !player.bankrupt);

  if (!later) {
    const { endTrigger } = state.settings;
    const outOfTurns = endTrigger.type === 'turnLimit' && state.round >= endTrigger.rounds;
    const outOfTime = endTrigger.type === 'timeLimitMinutes' && now - state.startedAt >= endTrigger.minutes * 60_000;
    if (outOfTurns || outOfTime) return finishGame(game);
    state.round += 1;
  }
  const next = later ?? activePlayers(state)[0]!;
  next.failedJailRolls = 0;
  state.currentPlayerId = next.id;
  state.turnNumber += 1;
  state.mustRoll = true;
  state.leftJail = false;
  state.doublesInARow = 0;
  state.offers = [];
  state.phase = { type: 'turn' };
  state.priceHistory.push(sharePrice(state));
  if (!later) maybeInviteToAuction(game, now);
}
