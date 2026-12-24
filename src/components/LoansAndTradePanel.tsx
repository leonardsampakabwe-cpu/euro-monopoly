import { useState } from 'react';
import {
  calculateAvailableCredit,
  calculateCreditLimit,
  getDeedBuybackQuote,
  getDowngradeQuote,
  getTile,
  isOwnableTile,
  isStreetTile,
  type GameAction,
  type GameState,
} from '../engine';

interface LoansAndTradePanelProps {
  state: GameState;
  actingPlayerId: string;
  localPlayerId: string | null;
  canAct: boolean;
  onDispatch: (action: GameAction) => void;
}

type TabKey = 'bank' | 'p2p' | 'assets' | 'trade';

export function LoansAndTradePanel({
  state,
  actingPlayerId,
  localPlayerId,
  canAct,
  onDispatch,
}: LoansAndTradePanelProps) {
  const [tab, setTab] = useState<TabKey>('bank');

  // Bank loan form state
  const [borrowInput, setBorrowInput] = useState('100');
  const [repayBankInput, setRepayBankInput] = useState('');

  // P2P loan form state
  const activePlayers = state.players.filter((p) => !p.isBankrupt);
  const [p2pLenderId, setP2pLenderId] = useState(localPlayerId ?? actingPlayerId);
  const [p2pBorrowerId, setP2pBorrowerId] = useState(
    activePlayers.find((p) => p.id !== (localPlayerId ?? actingPlayerId))?.id ?? '',
  );
  const [p2pAmount, setP2pAmount] = useState('100');
  const [repayP2pAmounts, setRepayP2pAmounts] = useState<Record<string, string>>({});

  // Trade form state
  const [tradePartnerId, setTradePartnerId] = useState(
    activePlayers.find((p) => p.id !== actingPlayerId)?.id ?? '',
  );
  const [offerCash, setOfferCash] = useState('0');
  const [requestCash, setRequestCash] = useState('0');
  const [offerTiles, setOfferTiles] = useState<number[]>([]);
  const [requestTiles, setRequestTiles] = useState<number[]>([]);

  const player = state.players.find((p) => p.id === actingPlayerId);
  if (!player) return null;

  const creditLimit = calculateCreditLimit(state, player.id);
  const availableCredit = calculateAvailableCredit(state, player.id);
  const maxBorrowNow = Math.min(availableCredit, state.bank.operatingReserve);
  const totalBankOwed = player.bankPrincipalOwed + player.bankInterestOwed;

  const parsedBorrow = parseInt(borrowInput, 10);
  const previewInterest =
    Number.isInteger(parsedBorrow) && parsedBorrow > 0
      ? Math.ceil(parsedBorrow * state.config.bank.loans.bankLoanInterestRate)
      : 0;
  const parsedRepayBank = parseInt(repayBankInput, 10);

  const canRepayOnTurn =
    canAct && (state.phase === 'PRE_ROLL' || state.phase === 'POST_ROLL');
  const canBorrowNow =
    canAct &&
    (state.phase === 'PRE_ROLL' ||
      state.phase === 'POST_ROLL' ||
      (state.phase === 'DEBT_RESOLUTION' &&
        state.pendingDebts[0]?.debtorId === player.id));

  const ownedTileConfigs = state.config.board.tiles.filter(
    (t) => isOwnableTile(t) && state.properties[t.id]?.ownerId === player.id,
  );

  const effectiveLenderId = localPlayerId ?? p2pLenderId;
  const effectiveTradeFromId = localPlayerId ?? actingPlayerId;
  const effectiveTradePartner =
    activePlayers.find((p) => p.id === tradePartnerId && p.id !== effectiveTradeFromId) ??
    activePlayers.find((p) => p.id !== effectiveTradeFromId);

  const myTradableTiles = state.config.board.tiles.filter(
    (t) =>
      isOwnableTile(t) &&
      state.properties[t.id]?.ownerId === effectiveTradeFromId &&
      state.properties[t.id]?.buildings === 0,
  );
  const partnerTradableTiles = effectiveTradePartner
    ? state.config.board.tiles.filter(
        (t) =>
          isOwnableTile(t) &&
          state.properties[t.id]?.ownerId === effectiveTradePartner.id &&
          state.properties[t.id]?.buildings === 0,
      )
    : [];

  const pendingBadgeCount =
    state.pendingP2POffers.length + state.pendingTrades.length;

  function toggleId(list: number[], id: number, setter: (next: number[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
      {/* Tab Bar */}
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800 text-[11px] font-semibold">
        {(
          [
            { key: 'bank', label: 'Bank Loan' },
            { key: 'p2p', label: `P2P (${state.p2pLoans.length})` },
            { key: 'assets', label: `Assets (${ownedTileConfigs.length})` },
            { key: 'trade', label: 'Trade' },
          ] as { key: TabKey; label: string }[]
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-lg py-1.5 px-1 transition cursor-pointer relative ${
              tab === item.key
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
            {item.key === 'p2p' && state.pendingP2POffers.length > 0 && (
              <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-amber-400 align-middle" />
            )}
            {item.key === 'trade' && state.pendingTrades.length > 0 && (
              <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-sky-400 align-middle" />
            )}
          </button>
        ))}
      </div>

      {/* Pending Offers Alert Strip if on another tab */}
      {pendingBadgeCount > 0 && tab !== 'p2p' && tab !== 'trade' && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200 flex items-center justify-between">
          <span>
            {state.pendingP2POffers.length > 0 && `${state.pendingP2POffers.length} P2P offer(s) `}
            {state.pendingTrades.length > 0 && `${state.pendingTrades.length} Trade offer(s) `}
            awaiting response.
          </span>
          <button
            type="button"
            onClick={() => setTab(state.pendingP2POffers.length > 0 ? 'p2p' : 'trade')}
            className="underline font-bold cursor-pointer"
          >
            View
          </button>
        </div>
      )}

      {/* TAB 1: BANK LOANS */}
      {tab === 'bank' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400 uppercase">Credit Limit</div>
              <div className="font-mono font-bold text-slate-100">€{creditLimit}</div>
              <div className="text-[10px] text-emerald-400 font-mono">
                Avail: €{availableCredit}
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400 uppercase">Bank Debt Owed</div>
              <div className="font-mono font-bold text-rose-300">€{totalBankOwed}</div>
              <div className="text-[10px] text-slate-400 font-mono">
                Prin €{player.bankPrincipalOwed} · Int €{player.bankInterestOwed}
              </div>
            </div>
          </div>

          {/* Borrow */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Borrow (10% flat fee, no deadline)</span>
              <span className="font-mono">Max: €{maxBorrowNow}</span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                max={maxBorrowNow}
                step={1}
                value={borrowInput}
                onChange={(e) => setBorrowInput(e.target.value)}
                disabled={!canBorrowNow || maxBorrowNow <= 0}
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100 disabled:opacity-40"
              />
              <button
                type="button"
                disabled={
                  !canBorrowNow ||
                  !Number.isInteger(parsedBorrow) ||
                  parsedBorrow <= 0 ||
                  parsedBorrow > maxBorrowNow
                }
                onClick={() =>
                  onDispatch({
                    type: 'TAKE_BANK_LOAN',
                    playerId: player.id,
                    principal: parsedBorrow,
                  })
                }
                className="rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold px-3 py-1.5 text-xs cursor-pointer shrink-0"
              >
                Borrow (+€{previewInterest} fee)
              </button>
            </div>
          </div>

          {/* Repay */}
          <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Repay Bank (interest first, then principal)</span>
              <button
                type="button"
                disabled={!canRepayOnTurn || totalBankOwed <= 0}
                onClick={() =>
                  setRepayBankInput(String(Math.min(player.cash, totalBankOwed)))
                }
                className="text-sky-400 hover:underline disabled:opacity-40 cursor-pointer"
              >
                Fill Max
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                max={totalBankOwed}
                step={1}
                value={repayBankInput}
                onChange={(e) => setRepayBankInput(e.target.value)}
                disabled={!canRepayOnTurn || totalBankOwed <= 0}
                placeholder="€ to repay"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100 disabled:opacity-40"
              />
              <button
                type="button"
                disabled={
                  !canRepayOnTurn ||
                  !Number.isInteger(parsedRepayBank) ||
                  parsedRepayBank <= 0 ||
                  parsedRepayBank > totalBankOwed ||
                  parsedRepayBank > player.cash
                }
                onClick={() => {
                  onDispatch({
                    type: 'REPAY_BANK_LOAN',
                    playerId: player.id,
                    amount: parsedRepayBank,
                  });
                  setRepayBankInput('');
                }}
                className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-3 py-1.5 text-xs cursor-pointer shrink-0"
              >
                Repay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: P2P LOANS */}
      {tab === 'p2p' && (
        <div className="space-y-3">
          {/* Propose 0% P2P Loan */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
            <div className="text-[11px] font-semibold text-slate-300">
              Offer 0% P2P Loan (No Deadline)
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <select
                value={effectiveLenderId}
                disabled={localPlayerId !== null}
                onChange={(e) => setP2pLenderId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                {activePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    From: {p.name} (€{p.cash})
                  </option>
                ))}
              </select>
              <select
                value={p2pBorrowerId}
                onChange={(e) => setP2pBorrowerId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                {activePlayers
                  .filter((p) => p.id !== effectiveLenderId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      To: {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                step={1}
                value={p2pAmount}
                onChange={(e) => setP2pAmount(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const amt = parseInt(p2pAmount, 10);
                  const borrower =
                    p2pBorrowerId && p2pBorrowerId !== effectiveLenderId
                      ? p2pBorrowerId
                      : activePlayers.find((p) => p.id !== effectiveLenderId)?.id;
                  if (!borrower || !Number.isInteger(amt) || amt <= 0) return;
                  onDispatch({
                    type: 'OFFER_P2P_LOAN',
                    lenderId: effectiveLenderId,
                    borrowerId: borrower,
                    amount: amt,
                  });
                }}
                className="rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-3 py-1.5 text-xs cursor-pointer"
              >
                Offer €{parseInt(p2pAmount, 10) || 0}
              </button>
            </div>
          </div>

          {/* Pending Offers */}
          {state.pendingP2POffers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Pending Offers
              </div>
              {state.pendingP2POffers.map((offer) => {
                const lender = state.players.find((p) => p.id === offer.lenderId);
                const borrower = state.players.find((p) => p.id === offer.borrowerId);
                const canRespond =
                  localPlayerId === null || localPlayerId === offer.borrowerId;
                return (
                  <div
                    key={offer.id}
                    className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-100">{lender?.name}</span> →{' '}
                      <span className="font-bold text-slate-100">{borrower?.name}</span>:{' '}
                      <span className="font-mono font-bold text-amber-300">
                        €{offer.amount}
                      </span>
                    </div>
                    {canRespond && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onDispatch({
                              type: 'RESPOND_P2P_LOAN',
                              playerId: offer.borrowerId,
                              offerId: offer.id,
                              accept: true,
                            })
                          }
                          className="rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-2 py-1 text-[11px] cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDispatch({
                              type: 'RESPOND_P2P_LOAN',
                              playerId: offer.borrowerId,
                              offerId: offer.id,
                              accept: false,
                            })
                          }
                          className="rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 px-2 py-1 text-[11px] cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Active P2P Ledger */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Active P2P Ledger
            </div>
            {state.p2pLoans.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No active P2P loans.</p>
            ) : (
              state.p2pLoans.map((loan) => {
                const lender = state.players.find((p) => p.id === loan.lenderId);
                const borrower = state.players.find((p) => p.id === loan.borrowerId);
                const isBorrowerTurn =
                  canRepayOnTurn && loan.borrowerId === player.id;
                const val = repayP2pAmounts[loan.id] ?? String(Math.min(loan.remainingAmount, player.cash));

                return (
                  <div
                    key={loan.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span>
                        <span className="font-semibold text-slate-200">{borrower?.name}</span>{' '}
                        owes{' '}
                        <span className="font-semibold text-slate-200">{lender?.name}</span>
                      </span>
                      <span className="font-mono font-bold text-amber-300">
                        €{loan.remainingAmount}
                      </span>
                    </div>
                    {isBorrowerTurn && (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={loan.remainingAmount}
                          value={val}
                          onChange={(e) =>
                            setRepayP2pAmounts((prev) => ({
                              ...prev,
                              [loan.id]: e.target.value,
                            }))
                          }
                          className="flex-1 min-w-0 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-mono text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const amt = parseInt(val, 10);
                            if (!Number.isInteger(amt) || amt <= 0) return;
                            onDispatch({
                              type: 'REPAY_P2P_LOAN',
                              playerId: player.id,
                              loanId: loan.id,
                              amount: amt,
                            });
                          }}
                          className="rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-2.5 py-1 text-[11px] cursor-pointer"
                        >
                          Repay
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MY ASSETS (Sell Buildings / Deed Buyback) */}
      {tab === 'assets' && (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {ownedTileConfigs.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              {player.name} does not own any properties yet.
            </p>
          ) : (
            ownedTileConfigs.map((tile) => {
              const prop = state.properties[tile.id];
              const buyback = getDeedBuybackQuote(state, player.id, tile.id);
              const sellOneQuote =
                isStreetTile(tile) && prop.buildings > 0
                  ? getDowngradeQuote(state, player.id, tile.id, prop.buildings - 1)
                  : null;
              const sellAllQuote =
                isStreetTile(tile) && prop.buildings > 0
                  ? getDowngradeQuote(state, player.id, tile.id, 0)
                  : null;
              const colorHex = isStreetTile(tile)
                ? state.config.board.colorGroups[tile.colorGroup]?.hex
                : '#475569';

              return (
                <div
                  key={tile.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-7 rounded-sm shrink-0"
                      style={{ backgroundColor: colorHex }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">
                        {tile.name}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Deed €{isOwnableTile(tile) ? tile.price : 0}
                        {prop.buildings > 0 && (
                          <span className="ml-1.5 text-amber-300">
                            {prop.buildings === 5 ? 'Hotel (Lv 5)' : `${prop.buildings} House(s)`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-1 shrink-0">
                    {sellOneQuote?.ok && canBorrowNow && (
                      <button
                        type="button"
                        onClick={() =>
                          onDispatch({
                            type: 'SELL_BUILDING',
                            playerId: player.id,
                            tileId: tile.id,
                            targetLevel: prop.buildings - 1,
                          })
                        }
                        className="rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                      >
                        -1 Lv (+€{sellOneQuote.refund})
                      </button>
                    )}
                    {!sellOneQuote?.ok && sellAllQuote?.ok && canBorrowNow && (
                      <button
                        type="button"
                        onClick={() =>
                          onDispatch({
                            type: 'SELL_BUILDING',
                            playerId: player.id,
                            tileId: tile.id,
                            targetLevel: 0,
                          })
                        }
                        className="rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                      >
                        Sell Hotel (+€{sellAllQuote.refund})
                      </button>
                    )}
                    {prop.buildings === 0 && buyback.ok && canBorrowNow && (
                      <button
                        type="button"
                        onClick={() =>
                          onDispatch({
                            type: 'SELL_DEED_TO_BANK',
                            playerId: player.id,
                            tileId: tile.id,
                          })
                        }
                        className="rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                        title="Sell unimproved deed back to Bank (collateral stripping allowed)"
                      >
                        Sell Deed (+€{buyback.payout})
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: PLAYER TRADES */}
      {tab === 'trade' && (
        <div className="space-y-3 text-xs">
          {/* Pending Trades */}
          {state.pendingTrades.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                Pending Trade Offers
              </div>
              {state.pendingTrades.map((tr) => {
                const from = state.players.find((p) => p.id === tr.fromPlayerId);
                const to = state.players.find((p) => p.id === tr.toPlayerId);
                const canRespond =
                  localPlayerId === null || localPlayerId === tr.toPlayerId;

                return (
                  <div
                    key={tr.id}
                    className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-2.5 space-y-1.5"
                  >
                    <div className="font-semibold text-slate-100">
                      {from?.name} → {to?.name}
                    </div>
                    <div className="text-[11px] text-slate-300 space-y-0.5">
                      <div>
                        Offers: €{tr.offerCash}
                        {tr.offerTileIds.length > 0 &&
                          ` + ${tr.offerTileIds.map((id) => getTile(state, id).name).join(', ')}`}
                      </div>
                      <div>
                        Requests: €{tr.requestCash}
                        {tr.requestTileIds.length > 0 &&
                          ` + ${tr.requestTileIds.map((id) => getTile(state, id).name).join(', ')}`}
                      </div>
                    </div>
                    {canRespond && (
                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onDispatch({
                              type: 'RESPOND_TRADE',
                              playerId: tr.toPlayerId,
                              tradeId: tr.id,
                              accept: true,
                            })
                          }
                          className="rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-2.5 py-1 text-[11px] cursor-pointer"
                        >
                          Accept ({to?.name})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDispatch({
                              type: 'RESPOND_TRADE',
                              playerId: tr.toPlayerId,
                              tradeId: tr.id,
                              accept: false,
                            })
                          }
                          className="rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 text-[11px] cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Propose Trade */}
          {effectiveTradePartner && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Propose Trade</span>
                <select
                  value={effectiveTradePartner.id}
                  onChange={(e) => {
                    setTradePartnerId(e.target.value);
                    setRequestTiles([]);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                >
                  {activePlayers
                    .filter((p) => p.id !== effectiveTradeFromId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        With: {p.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="text-[10px] text-slate-400">You Offer (€)</div>
                  <input
                    type="number"
                    min={0}
                    value={offerCash}
                    onChange={(e) => setOfferCash(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs"
                  />
                  <div className="max-h-24 overflow-y-auto space-y-1 pt-1">
                    {myTradableTiles.map((t) => (
                      <label key={t.id} className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={offerTiles.includes(t.id)}
                          onChange={() => toggleId(offerTiles, t.id, setOfferTiles)}
                          className="accent-emerald-500"
                        />
                        <span className="truncate">{t.name}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-slate-400">You Request (€)</div>
                  <input
                    type="number"
                    min={0}
                    value={requestCash}
                    onChange={(e) => setRequestCash(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs"
                  />
                  <div className="max-h-24 overflow-y-auto space-y-1 pt-1">
                    {partnerTradableTiles.map((t) => (
                      <label key={t.id} className="flex items-center gap-1.5 text-[10px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requestTiles.includes(t.id)}
                          onChange={() => toggleId(requestTiles, t.id, setRequestTiles)}
                          className="accent-sky-500"
                        />
                        <span className="truncate">{t.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const oCash = Math.max(0, parseInt(offerCash, 10) || 0);
                  const rCash = Math.max(0, parseInt(requestCash, 10) || 0);
                  if (
                    oCash === 0 &&
                    rCash === 0 &&
                    offerTiles.length === 0 &&
                    requestTiles.length === 0
                  ) {
                    return;
                  }
                  onDispatch({
                    type: 'OFFER_TRADE',
                    fromPlayerId: effectiveTradeFromId,
                    toPlayerId: effectiveTradePartner.id,
                    offerCash: oCash,
                    requestCash: rCash,
                    offerTileIds: offerTiles,
                    requestTileIds: requestTiles,
                  });
                  setOfferCash('0');
                  setRequestCash('0');
                  setOfferTiles([]);
                  setRequestTiles([]);
                }}
                className="w-full rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold py-1.5 text-xs cursor-pointer"
              >
                Send Trade Proposal
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
