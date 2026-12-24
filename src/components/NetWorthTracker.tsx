import { rankPlayers, type GameState } from '../engine';

interface NetWorthTrackerProps {
  state: GameState;
  remainingSeconds: number | null;
}

function formatTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function NetWorthTracker({ state, remainingSeconds }: NetWorthTrackerProps) {
  const rankings = rankPlayers(state);
  const activePlayer = state.players[state.currentPlayerIndex];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Live Net Worth Leaderboard
        </h3>
        {remainingSeconds !== null && (
          <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-mono font-bold text-amber-300">
            ⏱ {formatTime(remainingSeconds)}
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        {rankings.map((row, idx) => {
          const p = state.players.find((pl) => pl.id === row.playerId)!;
          const isTurn = activePlayer?.id === p.id && state.phase !== 'GAME_OVER';

          return (
            <div
              key={row.playerId}
              className={`rounded-xl border px-3 py-2 transition ${
                row.isBankrupt
                  ? 'border-slate-800/50 bg-slate-950/30 opacity-50'
                  : isTurn
                    ? 'border-amber-400/60 bg-slate-800/80 shadow-sm'
                    : 'border-slate-800 bg-slate-950/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-mono text-slate-500 w-4">
                    #{idx + 1}
                  </span>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/60"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="text-xs font-bold text-slate-100 truncate">
                    {p.name}
                  </span>
                  {row.isBankrupt && (
                    <span className="text-[10px] font-semibold text-rose-400 uppercase">
                      Bankrupt
                    </span>
                  )}
                </div>
                <span className="font-mono font-extrabold text-sm text-emerald-300 shrink-0">
                  €{row.netWorth.toLocaleString()}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono text-slate-400 pl-6">
                <span>Cash €{row.cash.toLocaleString()}</span>
                {p.shares > 0 && (
                  <span className="text-amber-300">
                    {p.shares.toFixed(1)} sh (€{row.shareValue})
                  </span>
                )}
                {row.propertyValue + row.buildingValue > 0 && (
                  <span className="text-sky-300">
                    Real Estate €{(row.propertyValue + row.buildingValue).toLocaleString()}
                  </span>
                )}
                {row.totalBankDebt > 0 && (
                  <span className="text-rose-400">
                    Bank -€{row.totalBankDebt.toLocaleString()}
                  </span>
                )}
                {row.netP2PBalance !== 0 && (
                  <span className={row.netP2PBalance > 0 ? 'text-emerald-400' : 'text-rose-300'}>
                    P2P {row.netP2PBalance > 0 ? '+' : '-'}€
                    {Math.abs(row.netP2PBalance).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
