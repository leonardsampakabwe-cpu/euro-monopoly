import { record } from './log';
import { euro } from './money';
import { bankCash, maxBankLoan, playerById, shareValue, totalBankDebt, totalShares } from './queries';
import { RuleError, type Bank, type Game, type GameState, type Player } from './types';

/** Stops anything that is not a whole number of at least 1, including NaN and text sent by a bad client. */
export function requireWhole(amount: number, what = 'The amount'): void {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new RuleError(`${what} must be a whole number of at least 1.`);
}

export function requireCash(player: Player, amount: number): void {
  if (player.cash < amount) throw new RuleError(`${player.name} does not have ${euro(amount)} in cash.`);
}

/** For what players may do at any time: not with money that they owe or have bid. `doing` is such as "build". */
export function requireFreeCash({ debts, phase }: GameState, player: Player, amount: number, doing: string): void {
  if (debts.some((debt) => debt.debtorId === player.id)) throw new RuleError(`Pay what you owe before you ${doing}.`);
  if (phase.type === 'auction' && phase.highBidderId === player.id && player.cash < amount + phase.highBid) {
    throw new RuleError(`You have the highest bid, so keep ${euro(phase.highBid)} for it.`);
  }
}

// The text of a payment goes into the history.

/** Bank income: half to each bucket. The operating reserve gets the odd euro. */
export function receiveIncome(state: GameState, from: Player, amount: number, text: string): void {
  const toMarket = Math.floor(amount / 2);
  record(state, from.id, text, () => {
    state.bank.marketBackingPool += toMarket;
    state.bank.operatingReserve += amount - toMarket;
  });
}

/** Player pays the Bank as normal income. */
export function payBank(state: GameState, player: Player, amount: number, text: string): void {
  requireCash(player, amount);
  player.cash -= amount;
  receiveIncome(state, player, amount, text);
}

function takeFromBank(bank: Bank, amount: number): void {
  const fromReserve = Math.min(amount, bank.operatingReserve);
  bank.operatingReserve -= fromReserve;
  bank.marketBackingPool -= amount - fromReserve;
}

/** The Bank pays a player, operating reserve first. If it runs short, it pays what it has left, so the text needs the real amount. */
export function bankPays(state: GameState, player: Player, amount: number, text: (paid: string) => string): void {
  const paid = Math.min(amount, bankCash(state));
  record(state, player.id, text(euro(paid)), () => takeFromBank(state.bank, paid));
  player.cash += paid;
}

/** GO is always paid in full. This is the only place new money can be created. */
export function payGoSalary({ data, state }: Game, player: Player): void {
  const { goSalary } = data.bank;
  const missing = Math.max(0, goSalary - bankCash(state));
  record(state, player.id, `${player.name} collected ${euro(goSalary)} for GO`, () => takeFromBank(state.bank, goSalary - missing));
  player.cash += goSalary;
  state.bank.emergencyIssued += missing;
}

/** Players can trade shares at any time. */
export function buyShares(state: GameState, player: Player, amount: number): void {
  requireWhole(amount);
  requireCash(player, amount);
  requireFreeCash(state, player, amount, 'buy shares');
  const pool = state.bank.marketBackingPool;
  if (pool === 0) throw new RuleError('Share buying is paused because the market pool is empty.');
  const newShares = (amount * totalShares(state)) / pool;
  player.cash -= amount;
  state.bank.marketBackingPool += amount;
  player.shares += newShares;
  record(state, player.id, `${player.name} bought ${newShares.toFixed(2)} shares for ${euro(amount)}`);
}

export function sellShares(state: GameState, player: Player, wanted: number | 'all'): void {
  const shares = wanted === 'all' ? player.shares : wanted;
  if (!Number.isFinite(shares) || shares <= 0) throw new RuleError('Choose how many shares to sell.');
  if (shares > player.shares) throw new RuleError(`${player.name} does not have that many shares.`);
  const payout = shareValue(state, shares);
  if (payout === 0) throw new RuleError('Those shares are worth less than €1 right now.');
  player.shares -= shares;
  player.cash += payout;
  state.bank.marketBackingPool -= payout;
  record(state, player.id, `${player.name} sold ${shares.toFixed(2)} shares for ${euro(payout)}`);
}

/** Players can borrow and repay at any time. */
export function borrow(game: Game, player: Player, principal: number): void {
  requireWhole(principal);
  const max = maxBankLoan(game, player.id);
  if (principal > max) throw new RuleError(`The most ${player.name} can borrow right now is ${euro(max)}.`);
  game.state.bank.operatingReserve -= principal;
  player.cash += principal;
  player.bankPrincipalOwed += principal;
  player.bankInterestOwed += Math.ceil(principal / 10);
  record(game.state, player.id, `${player.name} borrowed ${euro(principal)} from the Bank`);
}

/** Interest first (Bank income), then principal (all back to the operating reserve). */
export function repayBank(state: GameState, player: Player, amount: number): void {
  requireWhole(amount);
  requireCash(player, amount);
  if (amount > totalBankDebt(player)) throw new RuleError(`${player.name} owes the Bank only ${euro(totalBankDebt(player))}.`);
  requireFreeCash(state, player, amount, 'repay a loan');
  const interest = Math.min(amount, player.bankInterestOwed);
  const principal = amount - interest;
  player.cash -= amount;
  player.bankInterestOwed -= interest;
  player.bankPrincipalOwed -= principal;
  state.bank.operatingReserve += principal;
  const text = `${player.name} repaid ${euro(amount)} to the Bank`;
  receiveIncome(state, player, interest, interest > 0 ? `${text}, with ${euro(interest)} interest` : text);
}

export function repayPlayer(state: GameState, borrower: Player, loanId: string, amount: number): void {
  requireWhole(amount);
  const loan = state.p2pLoans.find((candidate) => candidate.id === loanId && candidate.borrowerId === borrower.id);
  if (!loan) throw new RuleError('That loan does not exist.');
  if (amount > loan.remainingAmount) throw new RuleError(`Only ${euro(loan.remainingAmount)} is left on that loan.`);
  requireCash(borrower, amount);
  requireFreeCash(state, borrower, amount, 'repay a loan');
  const lender = playerById(state, loan.lenderId);
  borrower.cash -= amount;
  lender.cash += amount;
  loan.remainingAmount -= amount;
  record(state, borrower.id, `${borrower.name} repaid ${euro(amount)} to ${lender.name}`);
  state.p2pLoans = state.p2pLoans.filter((candidate) => candidate.remainingAmount > 0);
}
