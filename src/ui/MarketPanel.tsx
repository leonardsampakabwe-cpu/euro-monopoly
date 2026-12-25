import { useState } from 'react';
import { activePlayers, playerById, sharePrice, shareValue, totalShares } from '../engine';
import { euro, euroCents, shareCount } from './format';
import { PriceMove } from './History';
import { AmountForm, Button, Field, inputClass, PlayerDot, Row } from './parts';
import { PriceChart } from './PriceChart';
import { viewerOf, whyNot, type Session } from './session';

/** Amounts most players trade in. */
const QUICK = [100, 250, 500];

export function MarketPanel({ session }: { session: Session }) {
  const { game } = session;
  const { state } = game;
  // On a shared screen everyone can trade, starting with the player who has to act.
  const viewerId = viewerOf(session);
  const [chosen, setChosen] = useState({ viewerId, traderId: viewerId });
  const traderId = chosen.viewerId === viewerId ? chosen.traderId : viewerId;
  const viewer = playerById(state, traderId);
  const price = sharePrice(state);
  const value = shareValue(state, viewer.shares);
  const [buying, setBuying] = useState('');
  const [selling, setSelling] = useState('');

  const buyProblem = whyNot(game, viewer.id, { type: 'buyShares', amount: 1 });
  const sellProblem = viewer.shares > 0 ? whyNot(game, viewer.id, { type: 'sellShares', shares: 'all' }) : 'You have no shares yet.';
  /** Players choose euros. Selling everything goes through "all" so no crumbs are left. */
  const sharesFor = (amount: number) => (amount >= value ? 'all' as const : (amount * totalShares(state)) / state.bank.marketBackingPool);
  const news = state.log.filter((line) => line.priceChange !== 0).reverse();
  const prices = state.phase.type === 'gameOver' ? state.priceHistory : [...state.priceHistory, price];

  return (
    <div className="space-y-5">
      <div>
        <p><strong className="text-3xl font-bold tabular-nums">{euroCents(price)}</strong> for one share</p>
        {news[0] && <p className="text-sm text-muted">{news[0].text}. <PriceMove change={news[0].priceChange} /></p>}
        <p className="text-sm text-muted tabular-nums">Highest {euroCents(Math.max(...prices))}, lowest {euroCents(Math.min(...prices))}</p>
      </div>
      <PriceChart prices={prices} />

      <div className="space-y-4">
        {session.meId === null && (
          <Field label="Who buys or sells?">
            {(id) => (
              <select
                id={id} className={inputClass} value={viewer.id}
                onChange={(event) => { setChosen({ viewerId, traderId: event.target.value }); setBuying(''); setSelling(''); }}
              >
                {activePlayers(state).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
              </select>
            )}
          </Field>
        )}
        <p>{viewer.name}: <strong>{shareCount(viewer.shares)} shares</strong>, worth {euro(value)}</p>
        <AmountForm
          label="Buy shares" action="Buy" value={buying} onChange={setBuying} max={buyProblem ? 0 : viewer.cash} quick={QUICK}
          problem={buyProblem} hint={Number(buying) > 0 && price > 0 ? `You get about ${shareCount(Number(buying) / price)} shares.` : undefined}
          onSubmit={async (amount) => { if (await session.send(viewer.id, { type: 'buyShares', amount })) setBuying(''); }}
        />
        <AmountForm
          label="Sell shares worth" action="Sell" value={selling} onChange={setSelling} max={sellProblem ? 0 : value} quick={QUICK}
          problem={sellProblem} hint={Number(selling) > 0 && price > 0 ? `That is about ${shareCount(Number(selling) / price)} shares.` : undefined}
          onSubmit={async (amount) => { if (await session.send(viewer.id, { type: 'sellShares', shares: sharesFor(amount) })) setSelling(''); }}
        />
        <Button disabled={!!sellProblem} onClick={() => session.send(viewer.id, { type: 'sellShares', shares: 'all' })}>
          Sell all for {euro(value)}
        </Button>
        {state.phase.type !== 'gameOver' && <p className="text-sm text-muted">You can trade shares at any time, even when it is not your turn.</p>}
      </div>

      <dl className="border-t border-line pt-3">
        <Row label="Market pool">{euro(state.bank.marketBackingPool)}</Row>
        <Row label="Bank reserve">{euro(state.bank.operatingReserve)}</Row>
        <Row label="Buildings left in the Bank">{state.bank.houses} houses, {state.bank.hotels} hotels</Row>
        <Row label="Bank’s own shares">{shareCount(state.bank.anchorShares)}</Row>
        {activePlayers(state).map((player) => (
          <Row key={player.id} label={<span className="flex items-center gap-2"><PlayerDot state={state} playerId={player.id} className="size-7" />{player.name}</span>}>
            {shareCount(player.shares)}
          </Row>
        ))}
      </dl>

      <section className="border-t border-line pt-3">
        <h3 className="mb-1 font-bold">Why the price moved</h3>
        {news.length === 0 ? <p className="text-sm text-muted">Each time the price moves, the reason shows here.</p> : (
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {news.map((line) => (
              <li key={line.id} className="flex justify-between gap-3">
                <span>{line.text}</span>
                <PriceMove change={line.priceChange} short className="shrink-0" />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
