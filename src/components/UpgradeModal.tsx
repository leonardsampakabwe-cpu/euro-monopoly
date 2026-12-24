import {
  getTile,
  getUpgradeQuote,
  isStreetTile,
  type GameAction,
  type GameState,
} from '../engine';

interface UpgradeModalProps {
  state: GameState;
  onDispatch: (action: GameAction) => void;
  onClose: () => void;
}

export function UpgradeModal({ state, onDispatch, onClose }: UpgradeModalProps) {
  const player = state.players[state.currentPlayerIndex];
  if (!player) return null;

  const tile = getTile(state, player.position);
  if (!isStreetTile(tile)) return null;

  const prop = state.properties[tile.id];
  if (!prop || prop.ownerId !== player.id) return null;

  const colorHex = state.config.board.colorGroups[tile.colorGroup]?.hex ?? '#64748b';
  const currentRent = tile.rents[prop.buildings];

  const targetLevels = [1, 2, 3, 4, 5].filter((lvl) => lvl > prop.buildings);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
        <div
          className="px-5 py-3.5 flex items-center justify-between"
          style={{ backgroundColor: colorHex }}
        >
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/80">
              Build-Where-You-Land
            </div>
            <h3 className="text-lg font-extrabold text-white">{tile.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-black/25 hover:bg-black/40 text-white px-2.5 py-1 text-xs font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between text-xs rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5">
            <div>
              <span className="text-slate-400">Current Level: </span>
              <span className="font-bold text-slate-100">
                {prop.buildings === 0 ? 'Unimproved (Lv 0)' : `${prop.buildings} House(s)`}
              </span>
            </div>
            <div className="font-mono text-emerald-300">
              Cash: €{player.cash.toLocaleString()}
            </div>
          </div>

          <div className="text-[11px] text-slate-400 flex justify-between px-1">
            <span>Cost per level: €{tile.houseCost} (50/50 Bank/Market inflow)</span>
            <span>
              Bank: {state.bank.housesAvailable}H · {state.bank.hotelsAvailable}HT
            </span>
          </div>

          <div className="space-y-2">
            {targetLevels.map((lvl) => {
              const quote = getUpgradeQuote(state, player.id, tile.id, lvl);
              const nextRent = tile.rents[lvl];
              const isHotel = lvl === 5;
              const pieceSummary = !quote.ok
                ? quote.error
                : isHotel
                  ? quote.housesBankDelta > 0
                    ? `Uses 1 Hotel, returns ${quote.housesBankDelta} House(s) to Bank`
                    : 'Direct to Hotel: uses 1 Hotel, 0 Houses'
                  : `Uses ${-quote.housesBankDelta} House(s) from Bank`;

              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={!quote.ok}
                  onClick={() => {
                    onDispatch({
                      type: 'UPGRADE_TILE',
                      playerId: player.id,
                      tileId: tile.id,
                      targetLevel: lvl,
                    });
                    onClose();
                  }}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition flex items-center justify-between gap-3 ${
                    quote.ok
                      ? isHotel
                        ? 'border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 cursor-pointer'
                        : 'border-slate-700 bg-slate-950/70 hover:border-emerald-500/60 hover:bg-slate-800/80 cursor-pointer'
                      : 'border-slate-800/70 bg-slate-950/30 opacity-50 cursor-not-allowed'
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold text-slate-100">
                      {isHotel ? 'Upgrade to Hotel (Lv 5)' : `Upgrade to ${lvl} House${lvl > 1 ? 's' : ''}`}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Rent: €{currentRent} →{' '}
                      <span className="text-emerald-300 font-semibold">€{nextRent}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{pieceSummary}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-sm text-amber-300">
                      €{(lvl - prop.buildings) * tile.houseCost}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
