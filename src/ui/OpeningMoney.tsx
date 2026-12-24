import { gameData } from '../data';
import { ANCHOR_SHARES, MIN_PLAYERS, openingMoney } from '../engine';
import { euro, euroCents } from './format';
import { Row } from './parts';

/** Where all the money is when the game starts. It depends on how many players there are. */
export function OpeningMoney({ players }: { players: number }) {
  const { bank } = gameData;
  // A game cannot start with fewer.
  const count = Math.max(players, MIN_PLAYERS);
  const { supply, dealt, operatingReserve, marketBackingPool } = openingMoney(bank, count);
  return (
    <section>
      <h2 className="mb-1 text-lg font-bold">Money at the start</h2>
      <dl>
        <Row label="All the money in the game">{euro(supply)}</Row>
        <Row label={`Dealt to ${count} players`}>{euro(dealt)}</Row>
        <Row label="Bank reserve">{euro(operatingReserve)}</Row>
        <Row label="Stock market pool">{euro(marketBackingPool)}</Row>
        <Row label="First share price">{euroCents(marketBackingPool / ANCHOR_SHARES)}</Row>
        <Row label="Buildings">{bank.houses} houses, {bank.hotels} hotels</Row>
      </dl>
    </section>
  );
}
