import type { GameState } from '../engine';

interface ActivityFeedProps {
  state: GameState;
}

export function ActivityFeed({ state }: ActivityFeedProps) {
  const entries = [...state.activityLog].reverse().slice(0, 40);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Turn Activity Feed
        </h3>
        <span className="text-[10px] text-slate-500 font-mono">
          {state.activityLog.length} events
        </span>
      </div>

      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
        {entries.map((entry) => {
          const actor = entry.playerId
            ? state.players.find((p) => p.id === entry.playerId)
            : null;
          const hasMarketImpact = Math.abs(entry.marketDelta) > 1e-6;

          return (
            <div
              key={entry.id}
              className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-2.5 py-2 text-[11px] leading-snug"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-1.5 min-w-0">
                  {actor && (
                    <span
                      className="w-2 h-2 rounded-full mt-1 shrink-0"
                      style={{ backgroundColor: actor.color }}
                    />
                  )}
                  <span className="text-slate-200">{entry.message}</span>
                </div>

                {hasMarketImpact && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-mono font-bold ${
                      entry.marketDelta > 0
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}
                    title={`Share price moved to €${entry.sharePriceAfter.toFixed(2)}`}
                  >
                    {entry.marketDelta > 0 ? '▲ +' : '▼ '}€{Math.abs(entry.marketDelta).toFixed(2)}
                  </span>
                )}
              </div>
              <div className="text-[9px] font-mono text-slate-500 mt-0.5 pl-3.5">
                R{entry.round} · Stock €{entry.sharePriceAfter.toFixed(2)}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
