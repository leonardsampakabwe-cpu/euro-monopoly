import { requireCash, requireWhole } from './bank';
import { record } from './log';
import { euro } from './money';
import { describeLevel } from './property';
import { holdingOf, isPledged, playerById, propertyById } from './queries';
import { RuleError, type Game, type GameState, type Offer, type Player, type TradeSide } from './types';

type NewOffer = Offer extends infer O ? (O extends Offer ? Omit<O, 'id'> : never) : never;

function requirePledgeable(game: Game, borrower: Player, tileId: string): void {
  const tile = propertyById(game, tileId);
  if (holdingOf(game.state, tileId).ownerId !== borrower.id) throw new RuleError(`${borrower.name} does not own ${tile.name}.`);
  if (isPledged(game.state, tileId)) throw new RuleError(`${tile.name} is already promised to a lender.`);
}

function requireTradeSide(game: Game, player: Player, side: TradeSide): void {
  if (side.cash !== 0) requireWhole(side.cash);
  if (side.jailCards !== 0) requireWhole(side.jailCards, 'The number of cards');
  requireCash(player, side.cash);
  if (player.jailCards.length < side.jailCards) throw new RuleError(`${player.name} does not have that many jail cards.`);
  if (new Set(side.tileIds).size !== side.tileIds.length) throw new RuleError('A property is listed twice.');
  for (const tileId of side.tileIds) {
    const tile = propertyById(game, tileId);
    if (holdingOf(game.state, tileId).ownerId !== player.id) throw new RuleError(`${player.name} does not own ${tile.name}.`);
    if (isPledged(game.state, tileId)) throw new RuleError(`${tile.name} is promised to a lender until the loan is repaid.`);
  }
}

/** Checks the whole deal. Used when it is offered and again when it is accepted, because things may have changed. */
function requireValid(game: Game, offer: NewOffer): void {
  const { state } = game;
  const debtorId = state.phase.type === 'debt' ? state.debts[0]!.debtorId : null;
  if (offer.fromId === offer.toId) throw new RuleError('You cannot make a deal with yourself.');
  const from = playerById(state, offer.fromId);
  const to = playerById(state, offer.toId);
  if (from.bankrupt || to.bankrupt) throw new RuleError('A bankrupt player cannot make deals.');

  if (offer.kind === 'loan') {
    requireWhole(offer.amount);
    requireCash(playerById(state, offer.lenderId), offer.amount);
    if (offer.lenderId === debtorId) throw new RuleError('A player who has to pay a debt cannot lend money.');
    if (offer.collateralTileId !== null) {
      requirePledgeable(game, playerById(state, offer.borrowerId), offer.collateralTileId);
    }
    return;
  }
  requireTradeSide(game, from, offer.give);
  requireTradeSide(game, to, offer.get);
  const sides = [offer.give, offer.get];
  if (sides.every((side) => side.cash === 0 && side.jailCards === 0 && side.tileIds.length === 0)) {
    throw new RuleError('This trade is empty.');
  }
  const cashToSender = offer.get.cash - offer.give.cash;
  if ((debtorId === from.id && cashToSender <= 0) || (debtorId === to.id && cashToSender >= 0)) {
    throw new RuleError('A player who has to pay a debt can only make trades that bring in cash.');
  }
}

/** A new offer replaces the sender's earlier offer of the same kind to the same player. */
export function addOffer(game: Game, offer: NewOffer): void {
  requireValid(game, offer);
  const { state } = game;
  state.offers = state.offers.filter(
    (old) => !(old.kind === offer.kind && old.fromId === offer.fromId && old.toId === offer.toId),
  );
  state.offers.push({ ...offer, id: `offer-${state.nextId++}` });
}

export function cancelOffer(state: GameState, player: Player, offerId: string): void {
  const offer = state.offers.find((candidate) => candidate.id === offerId);
  if (!offer || (offer.fromId !== player.id && offer.toId !== player.id)) throw new RuleError('That offer is no longer open.');
  state.offers = state.offers.filter((candidate) => candidate !== offer);
}

/** What a player gives in a trade, such as "€100, Riga with 2 houses and a jail card". */
export function describeSide(game: Game, side: TradeSide): string {
  const parts = side.tileIds.map((tileId) => {
    const { level } = holdingOf(game.state, tileId);
    return propertyById(game, tileId).name + (level > 0 ? ` with ${describeLevel(level)}` : '');
  });
  if (side.cash > 0) parts.unshift(euro(side.cash));
  if (side.jailCards > 0) parts.push(side.jailCards === 1 ? 'a jail card' : `${side.jailCards} jail cards`);
  const last = parts.pop();
  if (last === undefined) return 'nothing';
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}

function handOver(state: GameState, from: Player, to: Player, side: TradeSide): void {
  from.cash -= side.cash;
  to.cash += side.cash;
  for (const tileId of side.tileIds) {
    const holding = holdingOf(state, tileId);
    holding.ownerId = to.id;
    holding.acquiredOnTurn = state.turnNumber;
  }
}

export function acceptOffer(game: Game, player: Player, offerId: string): void {
  const { state } = game;
  const offer = state.offers.find((candidate) => candidate.id === offerId && candidate.toId === player.id);
  if (!offer) throw new RuleError('That offer is no longer open.');
  requireValid(game, offer);
  state.offers = state.offers.filter((candidate) => candidate !== offer);

  if (offer.kind === 'loan') {
    const { lenderId, borrowerId, amount, collateralTileId } = offer;
    const lender = playerById(state, lenderId);
    const borrower = playerById(state, borrowerId);
    lender.cash -= amount;
    borrower.cash += amount;
    state.p2pLoans.push({
      id: `loan-${state.nextId++}`, lenderId, borrowerId, remainingAmount: amount, collateralTileId,
    });
    const guarantee = collateralTileId === null ? '' : `, with ${propertyById(game, collateralTileId).name} as a guarantee`;
    record(state, lenderId, `${lender.name} lent ${borrower.name} ${euro(amount)}${guarantee}`);
    return;
  }
  const from = playerById(state, offer.fromId);
  record(state, from.id, `${from.name} gave ${player.name} ${describeSide(game, offer.give)} for ${describeSide(game, offer.get)}`);
  handOver(state, from, player, offer.give);
  handOver(state, player, from, offer.get);
  // Take both sets of cards before giving any back, so the same card cannot go both ways.
  const fromCards = from.jailCards.splice(0, offer.give.jailCards);
  const toCards = player.jailCards.splice(0, offer.get.jailCards);
  player.jailCards.push(...fromCards);
  from.jailCards.push(...toCards);
}
