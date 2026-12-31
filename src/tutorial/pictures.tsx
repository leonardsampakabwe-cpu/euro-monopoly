import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { gameData } from '../data';
import {
  describeSide, euro, holdingOf, playerById, sharePrice, shareValue, standings, worthOf, type Game, type TradeSide,
} from '../engine';
import { euroCents, levelName } from '../ui/format';
import { PlayerDot } from '../ui/parts';
import { ME, streetAt, ZOE } from './story';
import { useDirector, useView } from './useShow';

// The big cards that Rex shows over the board. They read the real game, so they change along with it.

/** Counts up or down to a new amount. */
export function Amount({ value, format = euro }: { value: number; format?: (value: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const first = from.current;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      const next = t === 1 ? value : first + (value - first) * (1 - (1 - t) ** 3);
      from.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A page in the background gets no frames.
    const late = setTimeout(() => { from.current = value; setShown(value); }, 1100);
    return () => { cancelAnimationFrame(frame); clearTimeout(late); };
  }, [value]);
  return <span className="tabular-nums">{format(format === euro ? Math.round(shown) : shown)}</span>;
}

export function Paper({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-panel p-5 shadow-2xl ${className}`}>{children}</div>;
}

export function Deed({ spot }: { spot: number }) {
  const { state } = useView((view) => view.game);
  const street = streetAt(spot);
  const { level, ownerId } = holdingOf(state, street.id);
  return (
    <Paper className="w-80 rotate-2 overflow-hidden p-0!">
      <div className="px-5 pt-4 pb-3" style={{ backgroundColor: gameData.board.groupColors[street.group] }}>
        <p className="font-condensed text-4xl font-semibold">{street.name}</p>
        <p>{street.street}</p>
      </div>
      <div className="p-5">
        {ownerId ? (
          <div className="mb-3">
            <p className="text-muted">Visitors pay you</p>
            <p key={level} className="tour-bump text-6xl font-bold text-gain"><Amount value={street.rents[level]!} /></p>
          </div>
        ) : <p className="mb-3 text-3xl font-bold">{euro(street.price)}</p>}
        <dl>
          {street.rents.map((rent, step) => (
            <div key={step} className={`flex justify-between rounded-md px-2 py-0.5 text-lg ${ownerId && step === level ? 'bg-accent font-bold' : ''}`}>
              <dt>{levelName(step)}</dt><dd className="tabular-nums">{euro(rent)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Paper>
  );
}

export function RentLadder({ spots, rents }: { spots: number[]; rents: number[] }) {
  const { state } = useView((view) => view.game);
  const owned = spots.filter((spot) => holdingOf(state, gameData.board.tiles[spot]!.id).ownerId === ME).length;
  return (
    <Paper className="w-[26rem] max-w-full">
      <p className="mb-3 text-xl font-bold">Rent for one visit</p>
      <div className="grid grid-cols-4 items-end gap-2">
        {rents.map((rent, index) => (
          <div key={rent} className="text-center">
            <div
              className={`grid place-items-end justify-center rounded-t-lg pb-2 text-xl font-bold transition-[background-color,opacity] duration-500 ${
                index < owned ? 'tour-rise bg-accent' : 'bg-board opacity-60'}`}
              style={{ height: `${4 + index * 2.6}rem` }}
            >
              {euro(rent)}
            </div>
            <p className="border-t-4 border-ink pt-1 text-sm">{index + 1} {index === 0 ? 'station' : 'stations'}</p>
          </div>
        ))}
      </div>
    </Paper>
  );
}

/** Three cards face down. Turning one over is the answer. */
export function CardPicker({ cards, picked }: { cards: string[]; picked?: number }) {
  const show = useDirector();
  return (
    <div className="flex justify-center gap-3 sm:gap-5" style={{ perspective: '60rem' }}>
      {cards.map((text, index) => (
        <button
          key={text} type="button" disabled={picked !== undefined} aria-label={picked === index ? text : `Card ${index + 1}`}
          className={`tour-card h-52 w-26 sm:h-72 sm:w-44 ${picked === index ? 'tour-card-open' : picked === undefined ? 'tour-card-ready' : 'opacity-30'}`}
          style={{ '--turn': `${(index - 1) * 5}deg`, '--wait': `${index * 0.15}s` } as CSSProperties} onClick={() => show.answer(String(index))}
        >
          <span className="tour-card-side grid place-items-center bg-[#d8572a] text-white">
            <span className="grid size-[86%] place-items-center rounded-lg border-3 border-white/80 font-condensed text-7xl font-semibold sm:text-9xl">?</span>
          </span>
          <span className="tour-card-side tour-card-front grid place-items-center bg-white p-3 text-center text-base font-semibold text-ink sm:text-xl">{text}</span>
        </button>
      ))}
    </div>
  );
}

export function JailTicket() {
  return (
    <div className="tour-swing w-80 max-w-full rounded-2xl border-[6px] border-accent-deep bg-accent p-6 text-center shadow-2xl">
      <p className="text-lg font-semibold">Chance</p>
      <p className="font-condensed text-5xl leading-none font-semibold">Get Out of Jail Free</p>
      <p className="mt-4 text-lg">Keep it, use it once, or sell it.</p>
    </div>
  );
}

export function AuctionBlock() {
  const { state } = useView((view) => view.game);
  // The last bid stays in sight for a moment when the auction is over.
  const last = useRef<{ bid: number; leader: string | null; spot: string } | null>(null);
  if (state.phase.type === 'auctionInvite') last.current = { bid: 0, leader: null, spot: state.phase.tileId };
  if (state.phase.type === 'auction') last.current = { bid: state.phase.highBid, leader: state.phase.highBidderId, spot: state.phase.tileId };
  if (!last.current) return null;
  const { bid, leader, spot } = last.current;
  const tile = gameData.board.tiles.find(({ id }) => id === spot)!;
  return (
    <Paper className="w-96 max-w-full text-center">
      <p className="text-xl font-bold">Auction: {tile.name}</p>
      <p className="text-muted">Normal price {'price' in tile && euro(tile.price)}</p>
      <p key={bid} className="tour-bump my-3 text-7xl font-bold">{bid === 0 ? 'No bid' : euro(bid)}</p>
      <div className="flex h-20 items-center justify-center gap-3 text-xl font-semibold">
        {leader
          ? <><PlayerDot state={state} playerId={leader} className="size-20" />{leader === ME ? 'You are winning' : `${playerById(state, leader).name} is winning`}</>
          : <span className="text-muted">Who starts?</span>}
      </div>
    </Paper>
  );
}

const WIDE = 420;
const HIGH = 170;

export function Market() {
  const { state } = useView((view) => view.game);
  const prices = state.priceHistory;
  const low = Math.min(...prices) * 0.97;
  const high = Math.max(...prices, prices[0]! * 1.2) * 1.02;
  const x = (index: number) => 8 + (index / Math.max(4, prices.length - 1)) * (WIDE - 26);
  const y = (price: number) => HIGH - 8 - ((price - low) / (high - low)) * (HIGH - 24);
  const now = prices.length - 1;
  const { shares } = playerById(state, ME);
  return (
    <Paper className="w-[28rem] max-w-full">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-muted">One share costs</p>
          <p key={prices.length} className="tour-bump text-5xl font-bold"><Amount value={sharePrice(state)} format={euroCents} /></p>
        </div>
        {shares > 0 && (
          <div className="text-right">
            <p className="text-muted">Your shares</p>
            <p className="text-3xl font-bold text-gain"><Amount value={shareValue(state, shares)} /></p>
          </div>
        )}
      </div>
      <svg viewBox={`0 0 ${WIDE} ${HIGH}`} className="mt-3 w-full" role="img" aria-label={`The share price went from ${euroCents(prices[0]!)} to ${euroCents(prices[now]!)}`}>
        <line x1={0} x2={WIDE} y1={HIGH - 3} y2={HIGH - 3} className="stroke-line" strokeWidth={2} />
        {prices.slice(1).map((price, index) => (
          <line
            key={index} x1={x(index)} y1={y(prices[index]!)} x2={x(index + 1)} y2={y(price)} pathLength={1} strokeWidth={6} strokeLinecap="round"
            className="tour-draw stroke-gain"
          />
        ))}
        <circle cx={x(now)} cy={y(prices[now]!)} r={10} className="fill-accent stroke-ink" strokeWidth={3} />
      </svg>
    </Paper>
  );
}

export function Trade({ give, get }: { give: TradeSide; get: TradeSide }) {
  const game = useView((view) => view.game);
  const side = (id: string, what: TradeSide, name: string) => (
    <div className="flex-1 self-stretch rounded-xl bg-board p-3 text-center">
      <PlayerDot state={game.state} playerId={id} className="size-24" />
      <p className="text-muted">{name}</p>
      <p className="text-2xl font-bold text-balance">{describeSide(game, what)}</p>
    </div>
  );
  return (
    <Paper className="w-[28rem] max-w-full">
      <div className="flex items-center gap-3">
        {side(ME, give, 'You give')}
        <svg viewBox="0 0 48 48" className="tour-shake size-12 shrink-0" aria-hidden>
          <path d="M6 16h30M28 6l10 10-10 10M42 34H12M20 24L10 34l10 10" fill="none" className="stroke-ink" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {side(ZOE, get, 'Zoe gives')}
      </div>
    </Paper>
  );
}

export function Rescue({ owed }: { owed: number }) {
  const { state } = useView((view) => view.game);
  const { cash } = playerById(state, ME);
  const full = Math.min(1, cash / owed);
  return (
    <Paper className="w-[28rem] max-w-full">
      <p className="text-xl font-bold">You need {euro(owed)}</p>
      <div className="my-3 h-16 overflow-hidden rounded-xl border-4 border-ink bg-white">
        <div className={`h-full w-full origin-left transition-transform duration-700 ${full === 1 ? 'bg-gain' : 'bg-accent'}`} style={{ transform: `scaleX(${full})` }} />
      </div>
      <p className="text-4xl font-bold"><Amount value={cash} /></p>
      <p className={`text-lg ${full === 1 ? 'font-bold text-gain' : 'text-muted'}`}>{full === 1 ? 'Enough!' : `${euro(owed - cash)} to go`}</p>
    </Paper>
  );
}

const endings: [string, string][] = [
  ['30 rounds', 'The normal game'],
  ['A time limit', 'For a short evening'],
  ['First bankruptcy', 'Quick and dangerous'],
  ['Last player standing', 'Until one is left'],
];

export function EndRules() {
  return (
    <div className="grid w-[30rem] max-w-full grid-cols-2 gap-3">
      {endings.map(([name, about], index) => (
        <Paper key={name} className={`tour-pop ${index === 0 ? 'bg-accent!' : ''}`}>
          <p className="text-2xl leading-tight font-bold">{name}</p>
          <p className="mt-1">{about}</p>
        </Paper>
      ))}
    </div>
  );
}

/** What a player has, as [name, amount, color]. */
function partsOf(game: Game, playerId: string): [string, number, string][] {
  const worth = worthOf(game, playerId);
  return ([
    ['Cash', worth.cash, 'var(--color-accent)'], ['Shares', worth.shares, '#8cc8ea'], ['Cities', worth.properties, '#ee9434'],
    ['Buildings', worth.buildings, '#2f9e58'], ['Loan', -worth.bankDebt, 'var(--color-danger)'],
  ] as [string, number, string][]).filter(([, amount]) => amount !== 0);
}

/** First only what everybody has. Then the towers grow, and the total comes out. */
export function WorthRace({ shown }: { shown: boolean }) {
  const game = useView((view) => view.game);
  const ranking = standings(game);
  const most = Math.max(...game.state.players.map(({ id }) => partsOf(game, id).reduce((sum, [, amount]) => sum + Math.max(0, amount), 0)));
  return (
    <Paper className="w-[36rem] max-w-full p-4!">
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {game.state.players.map(({ id, name }) => {
          const total = ranking.find((entry) => entry.playerId === id)!;
          const wins = shown && total.rank === 1;
          return (
            <div key={id} className={`flex flex-col rounded-xl p-2 text-center transition-colors duration-500 ${wins ? 'bg-accent/50' : 'bg-board'}`}>
              <div className={wins ? 'tour-shake' : ''}><PlayerDot state={game.state} playerId={id} className="size-20" /></div>
              <p className="text-lg font-bold">{name}</p>
              {shown ? (
                <>
                  <p className="tour-late text-2xl font-bold sm:text-3xl">{euro(total.netWorth)}</p>
                  <div className="mt-auto flex h-44 flex-col-reverse overflow-hidden rounded-lg">
                    {partsOf(game, id).filter(([, amount]) => amount > 0).map(([label, amount, color]) => (
                      <div key={label} className="tour-tower" style={{ height: `${(amount / most) * 100}%`, backgroundColor: color }} />
                    ))}
                  </div>
                </>
              ) : null}
              <dl className="mt-2 text-sm">
                {partsOf(game, id).map(([label, amount, color]) => (
                  <div key={label} className="flex items-center justify-between gap-1">
                    <dt className="flex items-center gap-1"><span className="size-3 rounded-sm" style={{ backgroundColor: color }} />{label}</dt>
                    <dd className="font-semibold tabular-nums">{euro(amount)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </Paper>
  );
}

/** A round stamp for the travel pass, one for every chapter. */
export function Stamp({ index, name, className = '' }: { index: number; name: string; className?: string }) {
  const color = ['#b8261d', '#1b56b0', '#1a7a45', '#7134a8', '#a85a00', '#0b7583'][index % 6];
  const size = name.length > 8 ? 25 : name.length > 6 ? 30 : 38;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={`Stamp: ${name}`} className={className} style={{ color, rotate: `${[-12, 8, -5, 14, -9, 6][index % 6]}deg` }}>
      <defs>
        <path id={`arc-${index}`} d="M28 100a72 72 0 0 1 144 0" />
        <path id={`dip-${index}`} d="M16 100a84 84 0 0 0 168 0" />
      </defs>
      <g fill="none" stroke="currentColor"><circle cx="100" cy="100" r="95" strokeWidth="7" /><circle cx="100" cy="100" r="62" strokeWidth="3" /></g>
      <g fill="currentColor" className="font-condensed font-semibold">
        <text fontSize="21"><textPath href={`#arc-${index}`} startOffset="50%" textAnchor="middle">Euro Monopoly</textPath></text>
        <text fontSize="21"><textPath href={`#dip-${index}`} startOffset="50%" textAnchor="middle">Seen by Rex</textPath></text>
        <text x="100" y={100 + size * 0.34} fontSize={size} textAnchor="middle">{name}</text>
      </g>
    </svg>
  );
}

