import { useState } from 'react';
import {
  getDebtRescueSummary,
  getDeedBuybackQuote,
  getDowngradeQuote,
  isOwnableTile,
  isStreetTile,
  type GameAction,
  type GameState,
} from '../engine';

interface DebtRescueModalProps {
  state: GameState;
  localPlayerId: string | null;
  onDispatch: (action: GameAction) => void;
}

export function DebtRescueModal({
  state,
  localPlayerId,
  onDispatch,
}: DebtRescueModalProps) {
  const [loanInput, setLoanInput] = useState('');
  const [p2pLenderId, setP2pLenderId] = useState('');
  const [p2pAmount, setP2pAmount] = useState('');

  if (state.phase !== 'DEBT_RESOLUTION' || state.pendingDebts.length === 0) {
    return null;
  }

  const debt = state.pendingDebts[0];
  const summary = getDebtRescueSummary(state);
  const debtor = state.players.find((p) => p.id === debt.debtorId);
  const creditor = debt.creditorId
    ? state.players.find((p) => p.id === debt.creditorId)
    : null;

  if (!summary || !debtor) return null;

  const isDebtorLocal = localPlayerId === null || localPlayerId === debtor.id;
  const otherSolventPlayers = state.players.filter(
    (p) => !p.isBankrupt && p.id !== debtor.id,
  );
  const chosenLenderId =
    p2pLenderId || (localPlayerId && localPlayerId !== debtor.id ? localPlayerId : otherSolventPlayers[0]?.id) || '';

  const ownedProps = state.config.board.tiles.filter(
    (t) => isOwnableTile(t) && state.properties[t.id]?.ownerId === debtor.id,
  );

  const incomingOffers = state.pendingP2POffers.filter(
    (o) => o.borrowerId === debtor.id,
  );

  const defaultBorrow = Math.min(summary.maxBankLoanNow, Math.max(1, summary.shortfall));
  const parsedLoan = loanInput ? parseInt(loanInput, 10) : defaultBorrow;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-rose-500/50 bg-slate-900 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-rose-500/15 border-b border-rose-500/30 px-5 py-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
              Guided Debt Rescue
            </span>
            <span className="text-xs font-mono text-slate-300">
              Owed to: {creditor ? creditor.name : 'Bank'}
            </span>
          </div>
          <h3 className="text-lg font-extrabold text-white mt-0.5">
            {debtor.name} owes €{summary.debtAmount.toLocaleString()}
          </h3>
          <p className="text-xs text-slate-300 mt-0.5">{debt.reason}</p>

          <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono">
            <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
              <div className="text-[10px] text-slate-400">Cash</div>
              <div className="text-sm font-bold text-slate-100">€{summary.currentCash}</div>
            </div>
            <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
              <div className="text-[10px] text-slate-400">Owed</div>
              <div className="text-sm font-bold text-rose-300">€{summary.debtAmount}</div>
            </div>
            <div
              className={`rounded-xl p-2 border ${
                summary.canPayNow
                  ? 'bg-emerald-500/20 border-emerald-500/50'
                  : 'bg-rose-500/20 border-rose-500/50'
              }`}
            >
              <div className="text-[10px] text-slate-200">Shortfall</div>
              <div
                className={`text-sm font-extrabold ${
                  summary.canPayNow ? 'text-emerald-300' : 'text-rose-200'
                }`}
              >
                {summary.canPayNow ? '€0 — Ready!' : `€${summary.shortfall}`}
              </div>
            </div>
          </div>
        </div>

        {/* Rescue Levers Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* 1. Liquidate Shares */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-100">1. Liquidate Stock Shares</div>
              <div className="text-slate-400 font-mono">
                Holding {debtor.shares.toFixed(2)} shares → €{summary.liquidatableShareValue}
              </div>
            </div>
            <button
              type="button"
              disabled={!isDebtorLocal || debtor.shares <= 0}
              onClick={() =>
                onDispatch({
                  type: 'SELL_SHARES',
                  playerId: debtor.id,
                  sellAll: true,
                })
              }
              className="rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-35 text-slate-950 font-bold px-3 py-1.5 cursor-pointer shrink-0"
            >
              Sell All Shares
            </button>
          </div>

          {/* 2. Emergency Bank Loan */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-100">2. Borrow from Bank (10% flat fee)</div>
              <span className="font-mono text-emerald-300">
                Max: €{summary.maxBankLoanNow}
              </span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                max={summary.maxBankLoanNow}
                value={loanInput || (defaultBorrow > 0 ? String(defaultBorrow) : '')}
                onChange={(e) => setLoanInput(e.target.value)}
                disabled={!isDebtorLocal || summary.maxBankLoanNow <= 0}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100 disabled:opacity-40"
              />
              <button
                type="button"
                disabled={
                  !isDebtorLocal ||
                  summary.maxBankLoanNow <= 0 ||
                  !Number.isInteger(parsedLoan) ||
                  parsedLoan <= 0 ||
                  parsedLoan > summary.maxBankLoanNow
                }
                onClick={() => {
                  onDispatch({
                    type: 'TAKE_BANK_LOAN',
                    playerId: debtor.id,
                    principal: parsedLoan,
                  });
                  setLoanInput('');
                }}
                className="rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-35 text-slate-950 font-bold px-3 py-1.5 cursor-pointer shrink-0"
              >
                Borrow €{parsedLoan > 0 ? parsedLoan : 0}
              </button>
            </div>
          </div>

          {/* 3. Sell Buildings or Unimproved Deeds */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-100">3. Sell Buildings / Deeds to Bank</div>
              <span className="font-mono text-slate-400">
                Bldgs €{summary.sellableBuildingValue} · Deeds €{summary.sellableDeedValue}
              </span>
            </div>
            {ownedProps.length === 0 ? (
              <p className="text-slate-500 italic">No properties owned.</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {ownedProps.map((tile) => {
                  const prop = state.properties[tile.id];
                  const sellOne =
                    isStreetTile(tile) && prop.buildings > 0
                      ? getDowngradeQuote(state, debtor.id, tile.id, prop.buildings - 1)
                      : null;
                  const sellAll =
                    isStreetTile(tile) && prop.buildings > 0
                      ? getDowngradeQuote(state, debtor.id, tile.id, 0)
                      : null;
                  const buyback = getDeedBuybackQuote(state, debtor.id, tile.id);

                  return (
                    <div
                      key={tile.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-1.5"
                    >
                      <span className="truncate text-slate-200">
                        {tile.name}
                        {prop.buildings > 0 && (
                          <span className="ml-1 text-amber-300 font-mono">
                            (Lv {prop.buildings})
                          </span>
                        )}
                      </span>
                      <div className="flex gap-1 shrink-0">
                        {sellOne?.ok && isDebtorLocal && (
                          <button
                            type="button"
                            onClick={() =>
                              onDispatch({
                                type: 'SELL_BUILDING',
                                playerId: debtor.id,
                                tileId: tile.id,
                                targetLevel: prop.buildings - 1,
                              })
                            }
                            className="rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-bold text-amber-200 cursor-pointer"
                          >
                            -1 Lv (+€{sellOne.refund})
                          </button>
                        )}
                        {!sellOne?.ok && sellAll?.ok && isDebtorLocal && (
                          <button
                            type="button"
                            onClick={() =>
                              onDispatch({
                                type: 'SELL_BUILDING',
                                playerId: debtor.id,
                                tileId: tile.id,
                                targetLevel: 0,
                              })
                            }
                            className="rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-bold text-amber-200 cursor-pointer"
                          >
                            Sell Hotel (+€{sellAll.refund})
                          </button>
                        )}
                        {prop.buildings === 0 && buyback.ok && isDebtorLocal && (
                          <button
                            type="button"
                            onClick={() =>
                              onDispatch({
                                type: 'SELL_DEED_TO_BANK',
                                playerId: debtor.id,
                                tileId: tile.id,
                              })
                            }
                            className="rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 px-2 py-0.5 text-[10px] font-bold text-rose-200 cursor-pointer"
                          >
                            Sell Deed (+€{buyback.payout})
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. 0% P2P Rescue Loan */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="font-bold text-slate-100">4. Emergency 0% P2P Loan</div>

            {incomingOffers.map((offer) => {
              const lender = state.players.find((p) => p.id === offer.lenderId);
              return (
                <div
                  key={offer.id}
                  className="flex items-center justify-between rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1.5"
                >
                  <span className="text-emerald-200">
                    {lender?.name} offered €{offer.amount}
                  </span>
                  {isDebtorLocal && (
                    <button
                      type="button"
                      onClick={() =>
                        onDispatch({
                          type: 'RESPOND_P2P_LOAN',
                          playerId: debtor.id,
                          offerId: offer.id,
                          accept: true,
                        })
                      }
                      className="rounded bg-emerald-500 text-slate-950 font-bold px-2.5 py-0.5 text-[11px] cursor-pointer"
                    >
                      Accept €{offer.amount}
                    </button>
                  )}
                </div>
              );
            })}

            {otherSolventPlayers.length > 0 && (
              <div className="flex gap-1.5">
                <select
                  value={chosenLenderId}
                  disabled={localPlayerId !== null && localPlayerId !== debtor.id}
                  onChange={(e) => setP2pLenderId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                >
                  {otherSolventPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (€{p.cash})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder={`€${Math.max(1, summary.shortfall)}`}
                  value={p2pAmount}
                  onChange={(e) => setP2pAmount(e.target.value)}
                  className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const amt = parseInt(p2pAmount || String(summary.shortfall), 10);
                    if (!chosenLenderId || !Number.isInteger(amt) || amt <= 0) return;
                    onDispatch({
                      type: 'OFFER_P2P_LOAN',
                      lenderId: chosenLenderId,
                      borrowerId: debtor.id,
                      amount: amt,
                    });
                    setP2pAmount('');
                  }}
                  className="rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-semibold px-2.5 py-1 text-[11px] cursor-pointer"
                >
                  Offer Bailout
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-800 bg-slate-950/90 px-5 py-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={!isDebtorLocal}
            onClick={() =>
              onDispatch({ type: 'DECLARE_BANKRUPTCY', playerId: debtor.id })
            }
            className="rounded-xl border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 text-rose-200 font-bold px-3.5 py-2 text-xs cursor-pointer"
          >
            Declare Bankruptcy
          </button>

          <button
            type="button"
            disabled={!isDebtorLocal || !summary.canPayNow}
            onClick={() => onDispatch({ type: 'PAY_DEBT', playerId: debtor.id })}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold px-5 py-2 text-xs sm:text-sm cursor-pointer shadow-lg shadow-emerald-500/20"
          >
            Pay €{summary.debtAmount.toLocaleString()} Now
          </button>
        </div>
      </div>
    </div>
  );
}
