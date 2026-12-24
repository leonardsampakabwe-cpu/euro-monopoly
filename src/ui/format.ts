export { euro } from '../engine';

const cents = new Intl.NumberFormat('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const euroCents = (amount: number) => `${amount < 0 ? '−' : ''}€${cents.format(Math.abs(amount))}`;
export const shareCount = (shares: number) => cents.format(shares);

/** 1st, 2nd, 3rd and so on, for up to 20. */
export const place = (rank: number) => `${rank}${['th', 'st', 'nd', 'rd'][rank] ?? 'th'}`;

export function levelName(level: number): string {
  if (level === 0) return 'No buildings';
  if (level === 5) return 'Hotel';
  return level === 1 ? '1 house' : `${level} houses`;
}
