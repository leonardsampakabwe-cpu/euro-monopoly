import { useState } from 'react';
import { euroCents } from './format';

const WIDTH = 320;
const HEIGHT = 130;
const LEFT = 44;
const RIGHT = 10;
const TOP = 10;
const BOTTOM = 20;

/** Share price after every turn. Point, or use the arrow keys, to read one turn. */
export function PriceChart({ prices }: { prices: number[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  if (prices.length < 2) return <p className="py-6 text-center text-sm text-muted">The chart starts after the first turn.</p>;

  const last = prices.length - 1;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const room = Math.max((max - min) * 0.12, max * 0.02, 0.05);
  const low = Math.max(0, min - room);
  const high = max + room;
  const x = (index: number) => LEFT + (index / last) * (WIDTH - LEFT - RIGHT);
  const y = (price: number) => TOP + ((high - price) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const path = prices.map((price, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(price).toFixed(1)}`).join('');
  const shown = Math.min(picked ?? last, last);
  const label = (index: number) => (index === 0 ? 'Start' : `After turn ${index}`);

  return (
    <div>
      <p className="mb-1 text-sm text-muted">
        <strong className="text-ink tabular-nums">{euroCents(prices[shown]!)}</strong> {picked === null ? 'latest' : label(shown).toLowerCase()}
      </p>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full touch-pan-y rounded-sm" role="img" tabIndex={0}
        aria-label={`Share price from ${euroCents(prices[0]!)} at the start to ${euroCents(prices[last]!)} now`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const along = (((event.clientX - box.left) / box.width) * WIDTH - LEFT) / (WIDTH - LEFT - RIGHT);
          setPicked(Math.round(Math.min(1, Math.max(0, along)) * last));
        }}
        onPointerLeave={() => setPicked(null)} onBlur={() => setPicked(null)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setPicked(Math.min(last, Math.max(0, shown + (event.key === 'ArrowLeft' ? -1 : 1))));
        }}
      >
        {[low + (high - low) * 0.1, (low + high) / 2, high - (high - low) * 0.1].map((tick) => (
          <g key={tick}>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick)} y2={y(tick)} className="stroke-line" strokeWidth={1} />
            <text x={LEFT - 6} y={y(tick) + 3.5} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{euroCents(tick)}</text>
          </g>
        ))}
        <text x={LEFT} y={HEIGHT - 5} className="fill-muted text-[11px]">Start</text>
        <text x={WIDTH - RIGHT} y={HEIGHT - 5} textAnchor="end" className="fill-muted text-[11px]">Turn {last}</text>
        {picked !== null && <line x1={x(shown)} x2={x(shown)} y1={TOP} y2={HEIGHT - BOTTOM} className="stroke-muted" strokeWidth={1} />}
        <path d={path} fill="none" className="stroke-table" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(shown)} cy={y(prices[shown]!)} r={4} className="fill-table stroke-panel" strokeWidth={2} />
      </svg>
      <details className="text-sm">
        <summary className="py-1 text-muted">Show as a table</summary>
        <div className="max-h-40 overflow-y-auto">
          <table className="w-full tabular-nums">
            <tbody>
              {prices.map((price, index) => (
                <tr key={index} className="border-t border-line">
                  <th scope="row" className="py-1 text-left font-normal">{label(index)}</th>
                  <td className="text-right">{euroCents(price)}</td>
                </tr>
              )).reverse()}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
