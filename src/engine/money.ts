import type { BankSetup } from '../data/schema';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/** Whole euros the way players read them, such as €1,500 or −€20. */
export function euro(amount: number): string {
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+$)/g, ',');
  return `${amount < 0 ? '−' : ''}€${digits}`;
}

/**
 * Rounds down to whole euros. The tiny correction stops decimal noise such as
 * 99.99999999999999 from costing a player €1.
 */
export function floorEuro(amount: number): number {
  return Math.floor(amount + 1e-9);
}

export function totalCashSupply(bank: Pick<BankSetup, 'denominations'>): number {
  return bank.denominations.reduce((sum, note) => sum + note.value * note.count, 0);
}

/** Where the money is when a game starts. Of what the Bank keeps, 10% backs the stock market and the rest is the operating reserve. */
export function openingMoney(bank: BankSetup, players: number) {
  const supply = totalCashSupply(bank);
  const dealt = bank.startingCash * players;
  const marketBackingPool = Math.floor((supply - dealt) / 10);
  return { supply, dealt, operatingReserve: supply - dealt - marketBackingPool, marketBackingPool };
}
