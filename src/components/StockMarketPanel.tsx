import { useState } from 'react';
import {
  calculateSharePrice,
  calculateTotalShares,
  type GameAction,
  type GameState,
} from '../engine';

interface StockMarketPanelProps {
  state: GameState;
  actingPlayerId: string | null;
  canBuy: boolean;
  canSell: boolean;
  onDispatch: (action: GameAction) => void;
}

export function StockMarketPanel({
  state,
  actingPlayerId,
  canBuy,
  canSell,
  onDispatch,
}: StockMarketPanelProps) {
  const [buyAmount, setBuyAmount] = useState('100');
  const [sellShares, setSellShares] = useState('');

  const sharePrice = calculateSharePrice(state);
  const totalShares = calculateTotalShares(state);
  const player = actingPlayerId
    ? state.players.find((p) => p.id === actingPlayerId)
    : undefined;

  const history = state.stockHistory;
  const lastPoint = history[history.length - 1];
  const prevPoint = history.length >= 2 ? history[history.length - 2] : null;
  const lastMove = prevPoint ? lastPoint.price - prevPoint.price : 0;

  // Build responsive SVG polyline for stock history
  const chartW = 300;
  const chartH = 74;
  const padX = 6;
  const padY = 8;

  const prices = history.map((h) => h.price);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = Math.max(maxP - minP, 0.5);

  const points = history.map((h, i) => {
    const x =
      history.length === 1
        ? chartW - padX
        : padX + (i / (history.length - 1)) * (chartW - padX * 2);
    const y = padY + (1 - (h.price - minP) / span) * (chartH - padY * 2);
    return { x, y, price: h.price };
  });

  const polylineStr =
    points.length === 1
      ? `${padX},${points[0].y} ${chartW - padX},${points[0].y}`
      : points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const areaStr =
    points.length === 1
      ? `${padX},${chartH} ${padX},${points[0].y} ${chartW - padX},${points[0].y} ${chartW - padX},${chartH}`
      : `${points[0].x.toFixed(1)},${chartH} ${polylineStr} ${points[points.length - 1].x.toFixed(1)},${chartH}`;

  const parsedBuy = parseInt(buyAmount, 10);
  const previewBuyShares =
    Number.isInteger(parsedBuy) && parsedBuy > 0 && sharePrice > 0
      ? parsedBuy / sharePrice
      : 0;

  const parsedSell = parseFloat(sellShares);
  const previewSellPayout =
    Number.isFinite(parsedSell) && parsedSell > 0
      ? Math.floor(parsedSell * sharePrice)
      : 0;

  const liquidationValue = player ? Math.floor(player.shares * sharePrice) : 0;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3.5">
      {/* Header + Live Share Price + Movement Pulse */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Bank-Backed Stock Market
          </h3>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-2xl font-black font-mono text-amber-300">
              €{sharePrice.toFixed(2)}
            </span>
            <span className="text-[11px] text-slate-400">/ share</span>
            {Math.abs(lastMove) > 1e-6 && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold font-mono ${
                  lastMove > 0
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
                title={lastPoint.reason}
              >
                {lastMove > 0 ? '▲' : '▼'} {lastMove > 0 ? '+' : ''}€{lastMove.toFixed(2)}
              </span>
            )}
          </div>
        </div>
        <div className="text-right text-[11px] font-mono">
          <div className="text-slate-400">
            Pool: <span className="text-amber-200 font-semibold">€{state.bank.marketBackingPool.toLocaleString()}</span>
          </div>
          <div className="text-slate-500">
            Shares: {totalShares.toFixed(1)} ({state.bank.bankAnchorShares} anchor)
          </div>
        </div>
      </div>

      {/* Price History SVG Sparkline */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2">
        <div className="flex justify-between text-[10px] font-mono text-slate-500 mb-1">
          <span>High €{maxP.toFixed(2)}</span>
          <span>100% Solvent Backing</span>
          <span>Low €{minP.toFixed(2)}</span>
        </div>
        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-16 overflow-visible">
          <defs>
            <linearGradient id="stockFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <polygon points={areaStr} fill="url(#stockFill)" />
          <polyline
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylineStr}
          />
          {points.length > 0 && (
            <circle
              cx={points[points.length - 1].x}
              cy={points[points.length - 1].y}
              r="3.2"
              fill="#fde68a"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
          )}
        </svg>
      </div>

      {/* Active Player Holdings & Trade Controls */}
      {player && (
        <div className="space-y-2.5 pt-1 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">
              {player.name}&apos;s Shares:{' '}
              <span className="font-mono font-bold text-slate-100">
                {player.shares.toFixed(2)}
              </span>
            </span>
            <span className="font-mono text-emerald-300 font-semibold">
              Value: €{liquidationValue.toLocaleString()}
            </span>
          </div>

          {/* Buy Shares */}
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                step={1}
                value={buyAmount}
                onChange={(e) => setBuyAmount(e.target.value)}
                disabled={!canBuy}
                placeholder="€ amount"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
              />
              <button
                type="button"
                disabled={!canBuy || !Number.isInteger(parsedBuy) || parsedBuy <= 0 || parsedBuy > player.cash || sharePrice <= 0}
                onClick={() =>
                  onDispatch({
                    type: 'BUY_SHARES',
                    playerId: player.id,
                    euroAmount: parsedBuy,
                  })
                }
                className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-3 py-1.5 text-xs transition cursor-pointer shrink-0"
              >
                Buy {previewBuyShares > 0 ? `(${previewBuyShares.toFixed(2)})` : ''}
              </button>
            </div>
            <div className="flex gap-1">
              {[100, 250, 500].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={!canBuy || player.cash < preset}
                  onClick={() => setBuyAmount(String(preset))}
                  className="flex-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-35 py-1 text-[10px] font-mono text-slate-300 cursor-pointer"
                >
                  €{preset}
                </button>
              ))}
              <button
                type="button"
                disabled={!canBuy || player.cash <= 0}
                onClick={() => setBuyAmount(String(player.cash))}
                className="flex-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-35 py-1 text-[10px] font-mono text-slate-300 cursor-pointer"
              >
                Max
              </button>
            </div>
          </div>

          {/* Sell Shares */}
          <div className="flex gap-1.5">
            <input
              type="number"
              min={0.01}
              step={0.5}
              value={sellShares}
              onChange={(e) => setSellShares(e.target.value)}
              disabled={!canSell || player.shares <= 0}
              placeholder="Shares to sell"
              className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-amber-500 focus:outline-none disabled:opacity-40"
            />
            <button
              type="button"
              disabled={!canSell || !Number.isFinite(parsedSell) || parsedSell <= 0 || parsedSell > player.shares + 1e-9}
              onClick={() => {
                onDispatch({
                  type: 'SELL_SHARES',
                  playerId: player.id,
                  shares: parsedSell,
                });
                setSellShares('');
              }}
              className="rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold px-2.5 py-1.5 text-xs transition cursor-pointer shrink-0"
            >
              Sell {previewSellPayout > 0 ? `(€${previewSellPayout})` : ''}
            </button>
            <button
              type="button"
              disabled={!canSell || player.shares <= 0}
              onClick={() => {
                onDispatch({
                  type: 'SELL_SHARES',
                  playerId: player.id,
                  sellAll: true,
                });
                setSellShares('');
              }}
              className="rounded-lg bg-rose-500/80 hover:bg-rose-500 disabled:opacity-40 text-white font-bold px-2.5 py-1.5 text-xs transition cursor-pointer shrink-0"
            >
              All
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
