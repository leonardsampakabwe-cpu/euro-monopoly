import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  holdingOf, isPledged, playerById, playerToAct, propertiesOf, standings, worthOf, type Game, type Player,
} from '../engine';
import { ActionPanel } from './ActionPanel';
import { Board } from './Board';
import { Countdown } from './Countdown';
import { DealsPanel, Offers } from './DealsPanel';
import { Dice } from './Dice';
import { euro, levelName, place } from './format';
import { History, Latest } from './History';
import { JailCards } from './JailCards';
import { LoansPanel } from './LoansPanel';
import { MarketPanel } from './MarketPanel';
import { setAnimations, useAnimationsOn } from './motion';
import { Button, Dialog, PlayerDot } from './parts';
import { PropertyDialog } from './PropertyDialog';
import { RescueDialog } from './RescueDialog';
import { canControl, canUpgrade, viewerOf, type Session } from './session';
import { useDiceRoll, type DiceView } from './useDiceRoll';
import { Score, WorthRows } from './Worth';

const wideQuery = window.matchMedia('(min-width: 48rem)');
function useWide(): boolean {
  return useSyncExternalStore((notify) => {
    wideQuery.addEventListener('change', notify);
    return () => wideQuery.removeEventListener('change', notify);
  }, () => wideQuery.matches);
}

const TABS = ['Market', 'Loans', 'Trade', 'Properties', 'History'] as const;
type Tab = (typeof TABS)[number];

/** How far the game is, and what is left of the things that run out. */
function Progress({ session }: { session: Session }) {
  const { state } = session.game;
  const { endTrigger } = state.settings;
  const isOver = state.phase.type === 'gameOver';
  return (
    <p className="flex flex-wrap gap-x-4 tabular-nums">
      <strong className="font-semibold">
        {endTrigger.type === 'turnLimit' ? `Round ${Math.min(state.round, endTrigger.rounds)} of ${endTrigger.rounds}` : `Round ${state.round}`}
      </strong>
      {endTrigger.type === 'timeLimitMinutes' && !isOver && (
        <strong className="font-semibold"><Countdown endsAt={state.startedAt + endTrigger.minutes * 60_000} clockOffset={session.clockOffset} /></strong>
      )}
      {session.roomCode && <span>Room {session.roomCode}</span>}
      <span className="hidden md:inline">{state.bank.houses} houses and {state.bank.hotels} hotels left</span>
    </p>
  );
}

export function GameScreen({ session: live }: { session: Session }) {
  const { session, dice, rollingCard } = useDiceRoll(live);
  const { game } = session;
  const { state } = game;
  const wide = useWide();
  const animations = useAnimationsOn();
  const [tab, setTab] = useState<Tab>('Market');
  const [openTile, setOpenTile] = useState<string | null>(null);
  const [showScore, setShowScore] = useState(state.phase.type === 'gameOver');
  const [leaving, setLeaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removeIsOpen = removingId !== null && session.removePlayer !== null && session.offlineIds.has(removingId);
  // If the player comes back, forget the question instead of asking again the next time they drop out.
  useEffect(() => { if (!removeIsOpen) setRemovingId(null); }, [removeIsOpen]);

  // The rescue screen opens by itself for each new debt, and can be closed to look at the board.
  const actor = playerToActOrNull(game);
  const debt = state.phase.type === 'debt' ? state.debts[0]! : null;
  const debtKey = debt && canControl(session, debt.debtorId) ? `${state.turnNumber}:${debt.debtorId}:${state.debts.length}:${debt.amount}` : null;
  const [rescueOpen, setRescueOpen] = useState(false);
  useEffect(() => {
    setRescueOpen(debtKey !== null);
    if (debtKey !== null) setOpenTile(null);
  }, [debtKey]);
  const isOver = state.phase.type === 'gameOver';
  useEffect(() => { if (isOver) setShowScore(true); }, [isOver]);

  const actions = (
    <ActionPanel
      session={session} dice={dice} rollingCard={rollingCard} showDice={wide} onOpenTile={setOpenTile}
      onRescue={() => setRescueOpen(true)} onStandings={() => setShowScore(true)} onRemove={setRemovingId}
    />
  );

  return (
    <div className="mx-auto min-h-dvh max-w-[96rem] p-2 md:p-4">
      <header className="mb-2 flex items-center justify-between gap-3 text-white md:mb-3">
        <Progress session={session} />
        <div className="flex shrink-0">
          <button type="button" className="min-h-10 rounded-md px-3 font-semibold hover:bg-table-deep" onClick={() => setAnimations(!animations)}>
            Animations {animations ? 'on' : 'off'}
          </button>
          <button type="button" className="min-h-10 rounded-md px-3 font-semibold hover:bg-table-deep" onClick={() => setLeaving(true)}>Leave game</button>
        </div>
      </header>
      {session.reconnecting && <p role="status" className="mb-2 rounded-md bg-accent px-3 py-2 font-semibold">Connection lost. Reconnecting.</p>}

      <main className="grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="mx-auto w-full lg:max-w-[calc(100dvh-5.5rem)]">
          <Board game={game} rolling={dice?.rolling ?? false} onOpen={setOpenTile}>
            {/* Leaves room at the edges for flags, houses and hotels. */}
            <div className="flex size-full flex-col items-center px-[5.5cqw] pt-[2.5cqw] pb-[7.5cqw]">
              <div className="my-auto w-full">{wide ? actions : <CompactCenter game={game} dice={dice} />}</div>
              <div className="w-full border-t border-line pt-2 text-center"><Latest state={state} /></div>
            </div>
          </Board>
          {!wide && <div className="mt-2 rounded-lg bg-panel p-4">{actions}</div>}
        </div>

        <div className="space-y-3">
          <Offers session={session} />
          <JailCards session={session} />
          <Players session={session} onRemove={setRemovingId} />
          <section className="rounded-lg bg-panel">
            <div role="tablist" aria-label="Game panels" className="flex border-b border-line px-2">
              {TABS.map((name) => (
                <button
                  key={name} type="button" role="tab" aria-selected={tab === name} id={`tab-${name}`} aria-controls="tab-panel" tabIndex={tab === name ? 0 : -1}
                  className={`-mb-px min-h-11 flex-1 border-b-3 px-1 font-semibold ${tab === name ? 'border-accent-deep' : 'border-transparent text-muted hover:text-ink'}`}
                  onClick={() => setTab(name)}
                  onKeyDown={(event) => {
                    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    const next = TABS[(TABS.indexOf(name) + step + TABS.length) % TABS.length]!;
                    setTab(next);
                    document.getElementById(`tab-${next}`)?.focus();
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} className="p-4">
              {/* The key clears half-filled forms when another player takes over a shared screen. */}
              <TabContent key={`${tab}:${actor && !isOver ? viewerOf(session) : ''}`} tab={tab} session={session} onOpenTile={setOpenTile} />
            </div>
          </section>
        </div>
      </main>

      {session.error && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-ink px-4 py-3 text-white shadow-lg">
          <span>{session.error}</span>
          <button type="button" className="min-h-10 rounded-md px-2 font-semibold underline" onClick={session.clearError}>OK</button>
        </div>
      )}
      {openTile && <PropertyDialog key={openTile} session={session} tileId={openTile} onClose={() => setOpenTile(null)} />}
      {debtKey && rescueOpen && (
        <RescueDialog
          key={debtKey} session={session} playerId={debt!.debtorId} onClose={() => setRescueOpen(false)}
          onTrade={() => { setRescueOpen(false); setTab('Trade'); }}
        />
      )}
      {isOver && showScore && <Score game={game} onClose={() => setShowScore(false)} onPlayAgain={session.playAgain} />}
      {removeIsOpen && <RemoveDialog session={session} playerId={removingId} onClose={() => setRemovingId(null)} />}
      {leaving && (
        <Dialog title="Leave this game?" onClose={() => setLeaving(false)}>
          <p className="mb-4">{session.meId ? 'The others will wait for you. You can come back from the start page, unless the host has removed you.' : 'The game on this computer will be deleted.'}</p>
          <Button variant="danger" onClick={session.leave}>Leave game</Button>
        </Dialog>
      )}
    </div>
  );
}

function RemoveDialog({ session, playerId, onClose }: { session: Session; playerId: string; onClose: () => void }) {
  const { state } = session.game;
  const { name } = playerById(state, playerId);
  const endsGame = state.players.filter((player) => !player.bankrupt).length === 2;
  return (
    <Dialog title={`Go on without ${name}?`} onClose={onClose}>
      <div className="space-y-4">
        <p>
          {name} will be out for good and cannot come back into this game. Their properties go back on sale, but a player they owe money to right now
          gets them instead. Properties promised for a loan go to the lender.
        </p>
        {endsGame && <p className="font-semibold">Only one player is left after this, so the game ends.</p>}
        <Button variant="danger" onClick={() => { session.removePlayer?.(playerId); onClose(); }}>Remove {name}</Button>
      </div>
    </Dialog>
  );
}

function playerToActOrNull(game: Game) {
  return game.state.phase.type === 'gameOver' ? null : playerToAct(game.state);
}

function CompactCenter({ game, dice }: { game: Game; dice: DiceView | null }) {
  const actor = playerToActOrNull(game);
  if (!actor) return null;
  if (game.state.phase.type === 'auctionInvite') return <p className="text-center font-bold">The Bank holds an auction</p>;
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <span className="flex items-center gap-2 font-bold"><PlayerDot state={game.state} playerId={actor.id} />{actor.name}</span>
      {dice && <Dice {...dice} />}
    </div>
  );
}

function TabContent({ tab, session, onOpenTile }: { tab: Tab; session: Session; onOpenTile: (tileId: string) => void }) {
  if (session.game.state.phase.type === 'gameOver' && (tab === 'Loans' || tab === 'Trade')) return <p className="text-muted">The game is over.</p>;
  switch (tab) {
    case 'Market': return session.game.state.phase.type === 'gameOver' ? <EndMarket session={session} /> : <MarketPanel session={session} />;
    case 'Loans': return <LoansPanel session={session} />;
    case 'Trade': return <DealsPanel session={session} />;
    case 'Properties': return <PropertyList session={session} onOpen={onOpenTile} />;
    case 'History': return <History state={session.game.state} />;
  }
}

/** After the game nobody is "to act", so show the winner's side of the market. */
function EndMarket({ session }: { session: Session }) {
  const { phase } = session.game.state;
  const winnerId = phase.type === 'gameOver' ? phase.winnerIds[0]! : null;
  return <MarketPanel session={{ ...session, meId: session.meId ?? winnerId }} />;
}

/** Everyone in turn order, with their place in the ranking. Open a player to see what they are worth. */
function Players({ session, onRemove }: { session: Session; onRemove: (playerId: string) => void }) {
  const { game } = session;
  const { state } = game;
  const [openId, setOpenId] = useState<string | null>(null);
  const actor = playerToActOrNull(game);
  const ranking = standings(game);
  const allEqual = ranking.every(({ rank }) => rank === 1);
  // Online, everyone answers an invite of the Bank at the same time.
  const isToAct = (player: Player) => (session.meId !== null && state.phase.type === 'auctionInvite'
    ? state.phase.waiting.includes(player.id) : player === actor);

  function status(player: Player): string {
    if (player.removed) return 'Left the game';
    if (player.bankrupt) return 'Bankrupt';
    if (session.offlineIds.has(player.id)) return 'Offline';
    const { rank } = ranking.find(({ playerId }) => playerId === player.id)!;
    const { total, bankDebt, playerLoans } = worthOf(game, player.id);
    const owed = bankDebt + Math.max(0, -playerLoans);
    const cards = player.jailCards.length;
    return [
      `${allEqual ? 'Worth' : `${place(rank)}, worth`} ${euro(total)}`,
      ...(owed > 0 ? [`owes ${euro(owed)}`] : []),
      ...(cards > 0 ? [`has ${cards === 1 ? 'a jail card' : `${cards} jail cards`}`] : []),
    ].join(', ');
  }

  return (
    <section aria-label="Players" className="rounded-lg bg-panel px-3 py-1">
      <ul className="divide-y divide-line">
        {state.players.map((player) => {
          const open = openId === player.id && !player.bankrupt;
          return (
            <li key={player.id} className={`-mx-3 px-3 py-2 ${isToAct(player) ? 'bg-accent/35' : ''} ${player.bankrupt ? 'opacity-60' : ''}`}>
              <div className="flex items-center gap-2">
                <button
                  type="button" disabled={player.bankrupt} aria-expanded={player.bankrupt ? undefined : open}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-md text-left" onClick={() => setOpenId(open ? null : player.id)}
                >
                  <PlayerDot state={state} playerId={player.id} className="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{player.name}{player.id === session.meId && ' (you)'}</span>
                    <span className="block text-sm text-muted">{status(player)}</span>
                  </span>
                  {!player.bankrupt && (
                    <>
                      <span className="text-lg font-bold tabular-nums">{euro(player.cash)}</span>
                      <svg viewBox="0 0 12 12" aria-hidden className={`size-3.5 shrink-0 text-muted transition-transform group-hover:text-ink ${open ? 'rotate-180' : ''}`}>
                        <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </>
                  )}
                </button>
                {session.removePlayer && actor && !player.bankrupt && session.offlineIds.has(player.id) && (
                  <Button aria-label={`Remove ${player.name}`} onClick={() => onRemove(player.id)}>Remove</Button>
                )}
              </div>
              {open && <div className="mt-2 rounded-md bg-white px-3 py-1.5"><WorthRows game={game} playerId={player.id} /></div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PropertyList({ session, onOpen }: { session: Session; onOpen: (tileId: string) => void }) {
  const { game } = session;
  const { state, data } = game;
  const owners = state.players.filter((player) => propertiesOf(game, player.id).length > 0);
  if (owners.length === 0) return <p className="text-muted">Nobody owns a property yet. Land on one to buy it.</p>;
  return (
    <div className="space-y-4">
      {state.phase.type !== 'gameOver' && <p className="text-sm text-muted">You can upgrade your streets at any time, even when it is not your turn.</p>}
      {owners.map((owner) => (
        <section key={owner.id}>
          <h3 className="mb-1 flex items-center gap-2 font-bold"><PlayerDot state={state} playerId={owner.id} />{owner.name}</h3>
          <ul>
            {propertiesOf(game, owner.id).map((tile) => {
              const { level } = holdingOf(state, tile.id);
              return (
                <li key={tile.id}>
                  <button type="button" className="flex min-h-9 w-full items-center gap-2 rounded-md px-1 text-left hover:bg-board pointer-coarse:min-h-11" onClick={() => onOpen(tile.id)}>
                    <span className="size-4 rounded-sm border border-muted/40" style={{ backgroundColor: tile.type === 'street' ? data.board.groupColors[tile.group] : undefined }} />
                    <span className="flex-1">{tile.name}</span>
                    <span className="text-sm text-muted">{isPledged(state, tile.id) ? 'Guarantee' : level > 0 ? levelName(level) : ''}</span>
                    {canUpgrade(session, owner.id, tile.id) && (
                      <span className="rounded-md border border-line bg-white px-2 py-0.5 text-sm font-semibold">Upgrade</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
