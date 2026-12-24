import { useState } from 'react';
import type { GameAction, GameState } from '../engine';
import { ActivityFeed } from './ActivityFeed';
import { BoardGrid } from './BoardGrid';
import { DebtRescueModal } from './DebtRescueModal';
import { GameOverModal } from './GameOverModal';
import { LoansAndTradePanel } from './LoansAndTradePanel';
import { NetWorthTracker } from './NetWorthTracker';
import { StockMarketPanel } from './StockMarketPanel';
import { UpgradeModal } from './UpgradeModal';

interface GameViewProps {
  state: GameState;
  /** null in local hotseat mode; set to connected playerId in Phase 3 multiplayer */
  localPlayerId: string | null;
  modeLabel?: string;
  errorToast: string | null;
  remainingSeconds: number | null;
  onClearError: () => void;
  onDispatch: (action: GameAction) => void;
  onExitToLobby: () => void;
}

export function GameView({
  state,
  localPlayerId,
  modeLabel = 'Local Hotseat',
  errorToast,
  remainingSeconds,
  onClearError,
  onDispatch,
  onExitToLobby,
}: GameViewProps) {
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  const activePlayer = state.players[state.currentPlayerIndex];
  const actingPlayerId =
    state.phase === 'DEBT_RESOLUTION' && state.pendingDebts[0]
      ? state.pendingDebts[0].debtorId
      : (activePlayer?.id ?? state.players[0].id);

  const canActAsCurrentPlayer =
    localPlayerId === null || localPlayerId === activePlayer?.id;

  const canActInPanels =
    localPlayerId === null || localPlayerId === actingPlayerId;

  const canBuyStock =
    canActAsCurrentPlayer &&
    (state.phase === 'PRE_ROLL' || state.phase === 'POST_ROLL');

  const canSellStock =
    canActInPanels &&
    (state.phase === 'PRE_ROLL' ||
      state.phase === 'POST_ROLL' ||
      (state.phase === 'DEBT_RESOLUTION' &&
        state.pendingDebts[0]?.debtorId === actingPlayerId));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-sm sm:text-base font-extrabold tracking-tight text-white">
            Euro Monopoly
          </span>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            {modeLabel}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {errorToast && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1 text-xs text-rose-200 flex items-center gap-2">
              <span>{errorToast}</span>
              <button
                type="button"
                onClick={onClearError}
                className="text-rose-300 hover:text-white font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onExitToLobby}
            className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 cursor-pointer"
          >
            Lobby
          </button>
        </div>
      </header>

      {/* Main Content: Board + Right Economic Sidebar */}
      <main className="flex-1 p-3 sm:p-4 max-w-[1440px] w-full mx-auto grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Board Column */}
        <div className="xl:col-span-7 2xl:col-span-7">
          <BoardGrid
            state={state}
            canActAsCurrentPlayer={canActAsCurrentPlayer}
            onDispatch={onDispatch}
            onOpenUpgradeModal={() => setUpgradeModalOpen(true)}
          />
        </div>

        {/* Financial & Activity Sidebar */}
        <div className="xl:col-span-5 2xl:col-span-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-4">
          <NetWorthTracker state={state} remainingSeconds={remainingSeconds} />

          <StockMarketPanel
            state={state}
            actingPlayerId={actingPlayerId}
            canBuy={canBuyStock}
            canSell={canSellStock}
            onDispatch={onDispatch}
          />

          <LoansAndTradePanel
            state={state}
            actingPlayerId={actingPlayerId}
            localPlayerId={localPlayerId}
            canAct={canActInPanels}
            onDispatch={onDispatch}
          />

          <ActivityFeed state={state} />
        </div>
      </main>

      {/* Modals */}
      {upgradeModalOpen && (
        <UpgradeModal
          state={state}
          onDispatch={onDispatch}
          onClose={() => setUpgradeModalOpen(false)}
        />
      )}

      <DebtRescueModal
        state={state}
        localPlayerId={localPlayerId}
        onDispatch={onDispatch}
      />

      <GameOverModal state={state} onBackToLobby={onExitToLobby} />
    </div>
  );
}
