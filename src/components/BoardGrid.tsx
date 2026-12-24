import { useState } from 'react';
import {
  calculateRent,
  getTile,
  isOwnableTile,
  isStreetTile,
  ownsFullColorGroup,
  type GameAction,
  type GameState,
  type TileConfig,
} from '../engine';

interface BoardGridProps {
  state: GameState;
  canActAsCurrentPlayer: boolean;
  onDispatch: (action: GameAction) => void;
  onOpenUpgradeModal: () => void;
}

/** Maps tile index 0..39 to 1-indexed CSS grid row/col on an 11x11 board */
function getTileGridPosition(tileId: number): { gridRow: number; gridColumn: number; side: 'bottom' | 'left' | 'top' | 'right' | 'corner' } {
  if (tileId === 0) return { gridRow: 11, gridColumn: 11, side: 'corner' };
  if (tileId > 0 && tileId < 10) return { gridRow: 11, gridColumn: 11 - tileId, side: 'bottom' };
  if (tileId === 10) return { gridRow: 11, gridColumn: 1, side: 'corner' };
  if (tileId > 10 && tileId < 20) return { gridRow: 11 - (tileId - 10), gridColumn: 1, side: 'left' };
  if (tileId === 20) return { gridRow: 1, gridColumn: 1, side: 'corner' };
  if (tileId > 20 && tileId < 30) return { gridRow: 1, gridColumn: 1 + (tileId - 20), side: 'top' };
  if (tileId === 30) return { gridRow: 1, gridColumn: 11, side: 'corner' };
  return { gridRow: 1 + (tileId - 30), gridColumn: 11, side: 'right' };
}

function getSpecialBadge(tile: TileConfig): string {
  switch (tile.type) {
    case 'go':
      return 'GO';
    case 'jail':
      return 'JAIL';
    case 'free_parking':
      return 'FREE';
    case 'go_to_jail':
      return 'GO TO JAIL';
    case 'chance':
      return '?';
    case 'community_chest':
      return 'CHEST';
    case 'tax':
      return `€${tile.taxAmount}`;
    case 'station':
      return 'RAIL';
    case 'utility':
      return 'UTIL';
    default:
      return '';
  }
}

export function BoardGrid({
  state,
  canActAsCurrentPlayer,
  onDispatch,
  onOpenUpgradeModal,
}: BoardGridProps) {
  const [inspectedTileId, setInspectedTileId] = useState<number | null>(null);

  const activePlayer = state.players[state.currentPlayerIndex];
  const currentTile = activePlayer ? getTile(state, activePlayer.position) : null;
  const currentProp = currentTile ? state.properties[currentTile.id] : undefined;

  const canUpgradeCurrentTile =
    canActAsCurrentPlayer &&
    state.phase === 'POST_ROLL' &&
    activePlayer &&
    !activePlayer.isBankrupt &&
    currentTile !== null &&
    isStreetTile(currentTile) &&
    currentProp?.ownerId === activePlayer.id &&
    currentProp.buildings < 5 &&
    (state.purchasedTileIdThisTurn !== currentTile.id ||
      state.config.rules.allowBuildOnPurchaseTurn);

  const canRoll =
    canActAsCurrentPlayer &&
    (state.phase === 'PRE_ROLL' || (state.phase === 'POST_ROLL' && state.canRollAgain));

  const canEndTurn =
    canActAsCurrentPlayer &&
    state.phase === 'POST_ROLL' &&
    !state.canRollAgain &&
    state.pendingDebts.length === 0;

  const inspectedTile = inspectedTileId !== null ? getTile(state, inspectedTileId) : null;
  const inspectedProp = inspectedTileId !== null ? state.properties[inspectedTileId] : undefined;
  const inspectedOwner = inspectedProp?.ownerId
    ? state.players.find((p) => p.id === inspectedProp.ownerId)
    : null;

  return (
    <div className="relative w-full aspect-square max-w-[820px] mx-auto select-none">
      <div
        className="w-full h-full grid gap-[2px] rounded-2xl border border-slate-700/80 bg-slate-800 p-[3px] shadow-2xl"
        style={{
          gridTemplateColumns: '1.35fr repeat(9, 1fr) 1.35fr',
          gridTemplateRows: '1.35fr repeat(9, 1fr) 1.35fr',
        }}
      >
        {state.config.board.tiles.map((tile) => {
          const pos = getTileGridPosition(tile.id);
          const prop = state.properties[tile.id];
          const owner = prop?.ownerId
            ? state.players.find((p) => p.id === prop.ownerId)
            : null;
          const playersHere = state.players.filter(
            (p) => !p.isBankrupt && p.position === tile.id,
          );
          const isActiveTile = activePlayer && !activePlayer.isBankrupt && activePlayer.position === tile.id;
          const colorHex =
            tile.type === 'street'
              ? state.config.board.colorGroups[tile.colorGroup]?.hex
              : undefined;

          return (
            <button
              key={tile.id}
              type="button"
              onClick={() =>
                setInspectedTileId((prev) => (prev === tile.id ? null : tile.id))
              }
              style={{
                gridRow: pos.gridRow,
                gridColumn: pos.gridColumn,
                boxShadow: owner ? `inset 0 0 0 2px ${owner.color}` : undefined,
              }}
              className={`relative flex flex-col justify-between overflow-hidden rounded-[4px] bg-slate-900 hover:bg-slate-800/95 text-left transition p-0.5 sm:p-1 cursor-pointer ${
                isActiveTile ? 'ring-2 ring-amber-400 z-10' : ''
              } ${inspectedTileId === tile.id ? 'ring-2 ring-sky-400 z-20' : ''}`}
              title={`${tile.name}${isOwnableTile(tile) ? ` (€${tile.price})` : ''}`}
            >
              {/* Street color header strip */}
              {colorHex ? (
                <div
                  className="w-full h-2 sm:h-2.5 rounded-[2px] flex items-center justify-center gap-0.5 px-0.5 shrink-0"
                  style={{ backgroundColor: colorHex }}
                >
                  {prop && prop.buildings >= 1 && prop.buildings <= 4 && (
                    Array.from({ length: prop.buildings }).map((_, i) => (
                      <span
                        key={i}
                        className="inline-block w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-[1px] bg-emerald-300 border border-slate-950 shadow-sm"
                        title={`${prop.buildings} house(s)`}
                      />
                    ))
                  )}
                  {prop && prop.buildings === 5 && (
                    <span
                      className="inline-block px-1 text-[8px] font-black leading-none rounded-[2px] bg-rose-600 text-white border border-white/70"
                      title="Hotel (Level 5)"
                    >
                      H
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight text-slate-400 truncate">
                  {getSpecialBadge(tile)}
                </div>
              )}

              {/* Tile Name */}
              <div className="text-[7px] sm:text-[9px] leading-[1.08] font-semibold text-slate-100 line-clamp-2 my-auto">
                {tile.name}
              </div>

              {/* Price & Ownership footer */}
              <div className="flex items-center justify-between gap-0.5">
                {isOwnableTile(tile) ? (
                  <span className="text-[7px] sm:text-[8px] font-mono text-slate-400">
                    €{tile.price}
                  </span>
                ) : (
                  <span />
                )}
                {owner && (
                  <span
                    className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full border border-white/80 shrink-0"
                    style={{ backgroundColor: owner.color }}
                    title={`Owned by ${owner.name}`}
                  />
                )}
              </div>

              {/* Player Tokens standing here */}
              {playersHere.length > 0 && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="flex flex-wrap items-center justify-center gap-0.5 max-w-[90%]">
                    {playersHere.map((p) => {
                      const isTurn = activePlayer?.id === p.id;
                      return (
                        <span
                          key={p.id}
                          style={{ backgroundColor: p.color }}
                          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 border-white text-[8px] font-black text-white flex items-center justify-center shadow-md transition-transform ${
                            isTurn ? 'scale-110 ring-2 ring-amber-300 animate-pulse' : ''
                          }`}
                          title={`${p.name}${p.inJail ? ' (In Jail)' : ''}`}
                        >
                          {p.name.slice(0, 1).toUpperCase()}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </button>
          );
        })}

        {/* Center Board Command Table */}
        <div
          style={{ gridRow: '2 / 11', gridColumn: '2 / 11' }}
          className="rounded-xl bg-slate-950/95 border border-slate-800 p-3 sm:p-5 flex flex-col justify-between overflow-hidden relative"
        >
          {/* Top Center: Title + Bank Pools */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-100">
                Euro Monopoly
              </h2>
              <p className="text-[11px] text-slate-400">
                Round {state.round}
                {state.config.rules.endTrigger.type === 'turnLimit'
                  ? ` / ${state.config.rules.endTrigger.maxRounds}`
                  : ''}
                {' · '}
                {state.bank.housesAvailable}H / {state.bank.hotelsAvailable}HT left
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <div className="rounded-lg bg-slate-900 border border-slate-800 px-2 py-1">
                <span className="text-slate-400 mr-1">OpRes</span>
                <span className="text-emerald-300 font-semibold">
                  €{state.bank.operatingReserve.toLocaleString()}
                </span>
              </div>
              <div className="rounded-lg bg-slate-900 border border-slate-800 px-2 py-1">
                <span className="text-slate-400 mr-1">MktPool</span>
                <span className="text-amber-300 font-semibold">
                  €{state.bank.marketBackingPool.toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          {/* Middle Center: Active Turn, Dice & Prompts */}
          <div className="my-auto flex flex-col items-center text-center gap-3 py-2">
            {activePlayer && (
              <div className="flex items-center gap-2">
                <span
                  className="w-3.5 h-3.5 rounded-full border border-white"
                  style={{ backgroundColor: activePlayer.color }}
                />
                <span className="text-base sm:text-lg font-bold text-slate-100">
                  {activePlayer.name}&apos;s Turn
                </span>
                {activePlayer.inJail && (
                  <span className="rounded-full bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                    IN JAIL ({activePlayer.jailTurns}/3)
                  </span>
                )}
              </div>
            )}

            {/* Dice Display */}
            <div className="flex items-center gap-2.5">
              {[0, 1].map((idx) => {
                const val = state.lastDice?.[idx];
                return (
                  <div
                    key={idx}
                    className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl border flex items-center justify-center text-lg sm:text-xl font-black font-mono shadow-inner ${
                      val
                        ? 'bg-slate-900 border-slate-600 text-white'
                        : 'bg-slate-900/50 border-slate-800 text-slate-600'
                    }`}
                  >
                    {val ?? '–'}
                  </div>
                );
              })}
              {state.lastDice && (
                <div className="text-left pl-1">
                  <div className="text-xs font-bold text-slate-200">
                    Total: {state.lastDice[0] + state.lastDice[1]}
                  </div>
                  {state.lastDice[0] === state.lastDice[1] && (
                    <div className="text-[10px] font-semibold text-amber-300">
                      Doubles!
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Current Tile Context */}
            {currentTile && (
              <div className="text-xs text-slate-400">
                Standing on{' '}
                <span className="font-semibold text-slate-100">{currentTile.name}</span>
                {isOwnableTile(currentTile) && (
                  <span className="ml-1 font-mono text-slate-300">
                    (€{currentTile.price})
                  </span>
                )}
              </div>
            )}

            {/* Drawn Card Banner */}
            {state.lastDrawnCard && (
              <div className="max-w-sm rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <span className="font-bold uppercase tracking-wider mr-1.5">
                  {state.lastDrawnCard.deck === 'chance' ? 'Chance:' : 'Community Chest:'}
                </span>
                {state.lastDrawnCard.card.text}
              </div>
            )}

            {/* Primary Turn Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {canActAsCurrentPlayer &&
                state.phase === 'PRE_ROLL' &&
                activePlayer?.inJail && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onDispatch({ type: 'PAY_JAIL_FINE', playerId: activePlayer.id })
                      }
                      disabled={activePlayer.cash < state.config.bank.jailFine}
                      className="rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold px-3.5 py-2 text-xs transition cursor-pointer"
                    >
                      Pay €{state.config.bank.jailFine} Fine
                    </button>
                    {activePlayer.getOutOfJailCards > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onDispatch({ type: 'USE_JAIL_CARD', playerId: activePlayer.id })
                        }
                        className="rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-3.5 py-2 text-xs transition cursor-pointer"
                      >
                        Use Jail Card
                      </button>
                    )}
                  </>
                )}

              {canRoll && activePlayer && (
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({ type: 'ROLL_DICE', playerId: activePlayer.id })
                  }
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-5 py-2.5 text-sm shadow-lg shadow-emerald-500/20 transition cursor-pointer"
                >
                  {state.canRollAgain ? 'Roll Doubles Again' : 'Roll Dice'}
                </button>
              )}

              {canActAsCurrentPlayer &&
                state.phase === 'AWAITING_BUY_DECISION' &&
                activePlayer &&
                currentTile &&
                isOwnableTile(currentTile) && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onDispatch({ type: 'BUY_PROPERTY', playerId: activePlayer.id })
                      }
                      disabled={activePlayer.cash < currentTile.price}
                      className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-4 py-2 text-xs sm:text-sm transition cursor-pointer"
                    >
                      Buy {currentTile.name} (€{currentTile.price})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDispatch({ type: 'DECLINE_PROPERTY', playerId: activePlayer.id })
                      }
                      className="rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-4 py-2 text-xs sm:text-sm transition cursor-pointer"
                    >
                      Pass
                    </button>
                  </>
                )}

              {canUpgradeCurrentTile && (
                <button
                  type="button"
                  onClick={onOpenUpgradeModal}
                  className="rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-4 py-2 text-xs sm:text-sm shadow-md transition cursor-pointer"
                >
                  Build Here (Up to Hotel)
                </button>
              )}

              {canEndTurn && activePlayer && (
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({ type: 'END_TURN', playerId: activePlayer.id })
                  }
                  className="rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-5 py-2 text-xs sm:text-sm transition cursor-pointer"
                >
                  End Turn
                </button>
              )}
            </div>
          </div>

          {/* Bottom Center: Clicked Tile Inspector Tooltip */}
          <div className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400 min-h-[44px] flex items-center justify-between gap-2">
            {inspectedTile ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-slate-100 font-semibold">
                    <span>#{inspectedTile.id} {inspectedTile.name}</span>
                    {inspectedOwner && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] text-white"
                        style={{ backgroundColor: inspectedOwner.color }}
                      >
                        {inspectedOwner.name}
                      </span>
                    )}
                    {isOwnableTile(inspectedTile) && !inspectedOwner && (
                      <span className="text-emerald-400">Unowned (€{inspectedTile.price})</span>
                    )}
                  </div>
                  {isStreetTile(inspectedTile) && (
                    <div className="text-[10px] text-slate-400 font-mono">
                      Build: €{inspectedTile.houseCost}/lv · Rents: €
                      {inspectedTile.rents.join(' / €')}
                      {inspectedOwner &&
                        inspectedProp?.buildings === 0 &&
                        ownsFullColorGroup(state, inspectedOwner.id, inspectedTile.colorGroup) && (
                          <span className="text-amber-300 ml-1">(2× Set Bonus: €{calculateRent(state, inspectedTile.id, 7)})</span>
                        )}
                    </div>
                  )}
                  {inspectedTile.type === 'station' && (
                    <div className="text-[10px] text-slate-400 font-mono">
                      Station Rents (1–4 owned): €{inspectedTile.rents.join(' / €')}
                    </div>
                  )}
                  {inspectedTile.type === 'utility' && (
                    <div className="text-[10px] text-slate-400 font-mono">
                      Utility Rent: {inspectedTile.diceMultipliers[0]}× (1 owned) or{' '}
                      {inspectedTile.diceMultipliers[1]}× (2 owned) dice total
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedTileId(null)}
                  className="text-slate-500 hover:text-slate-200 px-1.5 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            ) : (
              <span>Click any board tile to inspect its rent schedule, building cost, and owner.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
