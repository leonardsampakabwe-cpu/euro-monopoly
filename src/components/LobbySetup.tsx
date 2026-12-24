import { useState } from 'react';
import type { BankConfig, BoardConfig, EndTrigger, GameRulesConfig, PlayerSetup } from '../engine';
import { calculateTotalBillSupply } from '../engine';

const DEFAULT_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899'];

interface LobbySetupProps {
  bankConfig: BankConfig;
  boardConfig: BoardConfig;
  onStartGame: (players: PlayerSetup[], rules: GameRulesConfig) => void;
}

export function LobbySetup({ bankConfig, boardConfig, onStartGame }: LobbySetupProps) {
  const [players, setPlayers] = useState<PlayerSetup[]>([
    { id: 'p1', name: 'Player 1', color: DEFAULT_COLORS[0] },
    { id: 'p2', name: 'Player 2', color: DEFAULT_COLORS[1] },
    { id: 'p3', name: 'Player 3', color: DEFAULT_COLORS[2] },
    { id: 'p4', name: 'Player 4', color: DEFAULT_COLORS[3] },
  ]);

  const [allowBuildOnPurchaseTurn, setAllowBuildOnPurchaseTurn] = useState(true);
  const [bankBuybackRate, setBankBuybackRate] = useState(
    bankConfig.loans.defaultBankBuybackRate,
  );
  const [endTriggerType, setEndTriggerType] = useState<EndTrigger['type']>('turnLimit');
  const [maxRounds, setMaxRounds] = useState(30);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(30);

  const totalSupply = calculateTotalBillSupply(bankConfig);
  const startingPool = players.length * bankConfig.startingCashPerPlayer;
  const remainingBank = Math.max(0, totalSupply - startingPool);
  const initialMarketPool = Math.floor(remainingBank * bankConfig.stockMarket.marketBackingRatio);
  const initialOperating = remainingBank - initialMarketPool;
  const initialSharePrice =
    bankConfig.stockMarket.bankAnchorShares > 0
      ? initialMarketPool / bankConfig.stockMarket.bankAnchorShares
      : 0;

  function addPlayer() {
    if (players.length >= 6) return;
    const nextIdx = players.length + 1;
    setPlayers([
      ...players,
      {
        id: `p${nextIdx}`,
        name: `Player ${nextIdx}`,
        color: DEFAULT_COLORS[(nextIdx - 1) % DEFAULT_COLORS.length],
      },
    ]);
  }

  function removePlayer(idx: number) {
    if (players.length <= 2) return;
    setPlayers(players.filter((_, i) => i !== idx));
  }

  function updateName(idx: number, name: string) {
    setPlayers(players.map((p, i) => (i === idx ? { ...p, name } : p)));
  }

  function updateColor(idx: number, color: string) {
    setPlayers(players.map((p, i) => (i === idx ? { ...p, color } : p)));
  }

  function handleStart() {
    const cleaned = players.map((p, i) => ({
      ...p,
      id: `p${i + 1}`,
      name: p.name.trim() || `Player ${i + 1}`,
    }));

    let endTrigger: EndTrigger;
    if (endTriggerType === 'turnLimit') {
      endTrigger = { type: 'turnLimit', maxRounds: Math.max(1, maxRounds) };
    } else if (endTriggerType === 'timeLimitMinutes') {
      endTrigger = { type: 'timeLimitMinutes', minutes: Math.max(1, timeLimitMinutes) };
    } else if (endTriggerType === 'firstBankruptcy') {
      endTrigger = { type: 'firstBankruptcy' };
    } else {
      endTrigger = { type: 'lastPlayerStanding' };
    }

    onStartGame(cleaned, {
      allowBuildOnPurchaseTurn,
      bankBuybackRate,
      allowClassicMortgage: false,
      endTrigger,
    });
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 md:p-8">
      <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left: Players & Rules */}
        <section className="lg:col-span-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl space-y-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                Hotseat Mode
              </span>
              {boardConfig.meta?.isPlaceholder && (
                <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  Placeholder Euro Data
                </span>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              Custom Euro Monopoly
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Build-Where-You-Land, 100% Solvent Bank-Backed Stock Market, and Property-Backed &amp; 0% P2P Lending.
            </p>
          </div>

          {/* Players */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Players ({players.length}/6)
              </h2>
              <button
                type="button"
                onClick={addPlayer}
                disabled={players.length >= 6}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-slate-100 transition cursor-pointer"
              >
                + Add Player
              </button>
            </div>

            <div className="space-y-2">
              {players.map((p, idx) => (
                <div
                  key={p.id + idx}
                  className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2"
                >
                  <input
                    type="color"
                    value={p.color}
                    onChange={(e) => updateColor(idx, e.target.value)}
                    aria-label={`Color for ${p.name}`}
                    className="h-7 w-7 rounded-lg cursor-pointer bg-transparent border-0"
                  />
                  <input
                    type="text"
                    value={p.name}
                    onChange={(e) => updateName(idx, e.target.value)}
                    maxLength={20}
                    className="flex-1 bg-transparent text-sm font-medium text-slate-100 focus:outline-none"
                    placeholder={`Player ${idx + 1}`}
                  />
                  <span className="text-xs font-mono text-emerald-400">
                    €{bankConfig.startingCashPerPlayer.toLocaleString()}
                  </span>
                  {players.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removePlayer(idx)}
                      className="text-xs text-slate-500 hover:text-rose-400 px-1.5 py-1 cursor-pointer"
                      title="Remove player"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Configurable Rules */}
          <div className="space-y-4 pt-2 border-t border-slate-800">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Match Rules
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 block">
                <span className="text-xs text-slate-400 block">End Trigger</span>
                <select
                  value={endTriggerType}
                  onChange={(e) => setEndTriggerType(e.target.value as EndTrigger['type'])}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="turnLimit">Turn Limit (Rounds)</option>
                  <option value="timeLimitMinutes">Time Limit (Minutes)</option>
                  <option value="firstBankruptcy">First Bankruptcy</option>
                  <option value="lastPlayerStanding">Last Player Standing</option>
                </select>
              </label>

              {endTriggerType === 'turnLimit' && (
                <label className="space-y-1.5 block">
                  <span className="text-xs text-slate-400 block">Total Rounds</span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </label>
              )}

              {endTriggerType === 'timeLimitMinutes' && (
                <label className="space-y-1.5 block">
                  <span className="text-xs text-slate-400 block">Match Duration (Minutes)</span>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={timeLimitMinutes}
                    onChange={(e) =>
                      setTimeLimitMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </label>
              )}

              <label className="space-y-1.5 block">
                <span className="text-xs text-slate-400 block">
                  Deed Sell-Back Rate ({Math.round(bankBuybackRate * 100)}%)
                </span>
                <select
                  value={bankBuybackRate}
                  onChange={(e) => setBankBuybackRate(parseFloat(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={0.4}>40% of Deed Price</option>
                  <option value={0.5}>50% of Deed Price (Default)</option>
                  <option value={0.6}>60% of Deed Price</option>
                  <option value={0.75}>75% of Deed Price</option>
                </select>
              </label>

              <label className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 cursor-pointer self-end">
                <input
                  type="checkbox"
                  checked={allowBuildOnPurchaseTurn}
                  onChange={(e) => setAllowBuildOnPurchaseTurn(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500 rounded"
                />
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Build on Purchase Turn
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Upgrade immediately after buying a street
                  </span>
                </div>
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStart}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 text-sm tracking-wide shadow-lg shadow-emerald-500/20 transition cursor-pointer"
          >
            Start Local Hotseat Match
          </button>
        </section>

        {/* Right: Starting Economy Preview */}
        <aside className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Starting Bank Snapshot
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Finite Euro Supply</dt>
                <dd className="font-mono font-semibold text-slate-100">
                  €{totalSupply.toLocaleString()}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Dealt to Players</dt>
                <dd className="font-mono font-semibold text-sky-300">
                  €{startingPool.toLocaleString()}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Operating Reserve (90%)</dt>
                <dd className="font-mono font-semibold text-emerald-300">
                  €{initialOperating.toLocaleString()}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Market Backing Pool (10%)</dt>
                <dd className="font-mono font-semibold text-amber-300">
                  €{initialMarketPool.toLocaleString()}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Opening Share Price</dt>
                <dd className="font-mono font-semibold text-amber-200">
                  €{initialSharePrice.toFixed(2)}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-950/60 px-3.5 py-2.5 border border-slate-800/80">
                <dt className="text-slate-400">Building Pools</dt>
                <dd className="font-mono font-semibold text-slate-200">
                  {bankConfig.buildings.houses} Houses · {bankConfig.buildings.hotels} Hotels
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-400 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-200">Custom Economy Rules Active:</p>
            <p>• Build up to a Hotel in one landing on the street you stand on (no monopoly needed).</p>
            <p>• 100 Bank anchor shares guarantee 100% stock market solvency at all times.</p>
            <p>• Bank loans: 10% flat interest, no deadline, collateral stripping allowed.</p>
            <p>• P2P loans: 0% interest, written off on borrower bankruptcy.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
