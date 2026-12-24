import { rankPlayers, type GameState } from '../engine';

interface GameOverModalProps {
  state: GameState;
  onBackToLobby: () => void;
}

export function GameOverModal({ state, onBackToLobby }: GameOverModalProps) {
  if (state.phase !== 'GAME_OVER') return null;

  const rankings = state.finalRankings ?? rankPlayers(state);
  const winner = rankings[0];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-2xl w-full rounded-2xl border border-emerald-500/40 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="bg-emerald-500/15 border-b border-emerald-500/30 p-6 text-center space-y-1">
          <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">
            Match Complete
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            {winner ? `${winner.name} Wins!` : 'Game Over'}
          </h2>
          {state.gameOverReason && (
            <p className="text-xs text-slate-300">{state.gameOverReason}</p>
          )}
        </div>

        <div className="p-5 overflow-x-auto">
          <table className="w-full text-xs text-left font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2 font-sans">Player</th>
                <th className="py-2 px-2 text-right">Cash</th>
                <th className="py-2 px-2 text-right">Shares</th>
                <th className="py-2 px-2 text-right">Deeds+Bldg</th>
                <th className="py-2 px-2 text-right">Bank Debt</th>
                <th className="py-2 px-2 text-right">Net P2P</th>
                <th className="py-2 pl-2 text-right text-emerald-300">Net Worth</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rankings.map((r, idx) => (
                <tr key={r.playerId} className={idx === 0 ? 'bg-emerald-500/10' : ''}>
                  <td className="py-2.5 pr-2 text-slate-400">#{idx + 1}</td>
                  <td className="py-2.5 pr-2 font-sans font-bold text-slate-100">
                    {r.name}
                    {r.isBankrupt && (
                      <span className="ml-1.5 text-[10px] text-rose-400 uppercase">
                        Bankrupt
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right">€{r.cash}</td>
                  <td className="py-2.5 px-2 text-right text-amber-300">€{r.shareValue}</td>
                  <td className="py-2.5 px-2 text-right text-sky-300">
                    €{r.propertyValue + r.buildingValue}
                  </td>
                  <td className="py-2.5 px-2 text-right text-rose-400">
                    -€{r.totalBankDebt}
                  </td>
                  <td className="py-2.5 px-2 text-right">
                    {r.netP2PBalance >= 0 ? `+€${r.netP2PBalance}` : `-€${Math.abs(r.netP2PBalance)}`}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-extrabold text-emerald-300">
                    €{r.netWorth.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-800 p-4 flex justify-end bg-slate-950/70">
          <button
            type="button"
            onClick={onBackToLobby}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-5 py-2.5 text-sm cursor-pointer"
          >
            New Match
          </button>
        </div>
      </div>
    </div>
  );
}
