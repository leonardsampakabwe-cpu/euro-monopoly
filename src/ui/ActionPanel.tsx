import { useState } from 'react';
import {
  auctionsAllowed, cardById, holdingOf, isPledged, MAX_JAIL_ROLLS, playerById, playerToAct, propertiesOf, propertyById, tileUnder,
  type Game,
} from '../engine';
import { Dice } from './Dice';
import { euro } from './format';
import { Button, inputClass, PlayerDot } from './parts';
import { canControl, canUpgrade, whyNot, type Move, type Session } from './session';
import type { DiceView } from './useDiceRoll';

function BidForm({ highBid, cash, onBid, onPass }: {
  highBid: number; cash: number; onBid: (amount: number) => void; onPass: () => void;
}) {
  const [value, setValue] = useState('');
  const amount = Number(value);
  const valid = Number.isInteger(amount) && amount > highBid && amount <= cash;
  const steps = [1, 10, 50].map((step) => highBid + step).filter((bid) => bid <= cash);
  return (
    <form className="flex flex-col items-center gap-2" onSubmit={(event) => { event.preventDefault(); if (valid) { onBid(amount); setValue(''); } }}>
      <div className="flex flex-wrap justify-center gap-2">
        {steps.map((bid) => <Button key={bid} onClick={() => onBid(bid)}>Bid {euro(bid)}</Button>)}
      </div>
      <div className="flex gap-2">
        <input
          type="number" inputMode="numeric" min={highBid + 1} max={cash} aria-label="Your bid in euros" placeholder="Other bid"
          className={`${inputClass} max-w-32`} value={value} onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" variant="primary" disabled={!valid}>Bid</Button>
        <Button onClick={onPass}>Pass</Button>
      </div>
    </form>
  );
}

/** What is happening now, and the buttons for the player who has to act. */
export function ActionPanel({ session, dice, rollingCard, showDice, onOpenTile, onRescue, onStandings, onRemove }: {
  session: Session; dice: DiceView | null; rollingCard: string | null; showDice: boolean;
  onOpenTile: (tileId: string) => void; onRescue: () => void; onStandings: () => void;
  onRemove: (playerId: string) => void;
}) {
  const { game } = session;
  const { state, data } = game;
  const { phase } = state;

  if (phase.type === 'gameOver') {
    const names = phase.winnerIds.map((id) => playerById(state, id).name);
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="text-2xl font-bold text-balance">{names.join(' and ')} {names.length > 1 ? 'share the win' : 'wins'}</p>
        <Button variant="primary" onClick={onStandings}>See the final score</Button>
      </div>
    );
  }

  const actor = playerToAct(state);
  const mine = canControl(session, actor.id);
  const send = (move: Move) => session.send(actor.id, move);
  const tile = tileUnder(game, actor);
  const rolling = dice?.rolling ?? false;
  const cardId = rolling ? rollingCard : dice && phase.type !== 'auction' ? state.lastCardId : null;

  return (
    <div className="flex w-full flex-col items-center gap-3 text-center">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <PlayerDot state={state} playerId={actor.id} />
        {session.meId === actor.id ? 'Your turn' : phase.type === 'turn' || phase.type === 'buyDecision' ? `${actor.name}’s turn` : actor.name}
      </h2>
      {showDice && dice && phase.type !== 'auction' && <Dice {...dice} />}
      {cardId && (
        <p className="max-w-sm rounded-md border border-line bg-white px-3 py-2 text-sm text-pretty">{cardById(game, cardId).text}</p>
      )}
      {/* Keeps its place while the dice roll, so they land where they stay. */}
      <div className={`flex w-full flex-col items-center gap-3 ${rolling ? 'pointer-events-none opacity-0' : ''}`}>
        <Situation game={game} />
        {mine ? buttons() : (
          <p className="text-muted">{session.offlineIds.has(actor.id) ? `${actor.name} is offline. Waiting for them to come back.` : `Waiting for ${actor.name}.`}</p>
        )}
        {!mine && session.meId && propertiesOf(game, session.meId).some((owned) => canUpgrade(session, session.meId!, owned.id)) && (
          <p className="text-sm text-balance text-muted">You can upgrade your streets while you wait. Tap one on the board.</p>
        )}
        {!mine && session.meId && <LendButton session={session} meId={session.meId} />}
        {!mine && session.removePlayer && session.offlineIds.has(actor.id) && (
          <Button onClick={() => onRemove(actor.id)}>Go on without {actor.name}</Button>
        )}
      </div>
    </div>
  );

  function buttons() {
    if (phase.type === 'auction') {
      return (
        <BidForm
          highBid={phase.highBid} cash={actor.cash}
          onBid={(amount) => send({ type: 'bid', amount })} onPass={() => send({ type: 'passBid' })}
        />
      );
    }
    if (phase.type === 'debt') return <Button variant="primary" onClick={onRescue}>See ways to raise cash</Button>;
    if (phase.type === 'buyDecision') {
      const { price } = propertyById(game, phase.tileId);
      const auction = auctionsAllowed(state);
      return (
        <>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" disabled={actor.cash < price} onClick={() => send({ type: 'buyProperty' })}>Buy for {euro(price)}</Button>
            <Button onClick={() => send({ type: 'declineProperty' })}>{auction ? 'Send to auction' : 'Do not buy'}</Button>
          </div>
          {auction && <p className="text-sm text-muted">If you send it to auction, only the others can bid.</p>}
          {actor.cash < price && <p className="text-sm text-muted">You have {euro(actor.cash)}. You can sell shares or borrow first.</p>}
        </>
      );
    }
    const holding = tile.type === 'street' ? holdingOf(state, tile.id) : null;
    const canBuild = holding?.ownerId === actor.id && holding.level < 5 && !(
      holding.acquiredOnTurn === state.turnNumber && !state.settings.allowBuildOnPurchaseTurn);
    return (
      <div className="flex flex-wrap justify-center gap-2">
        {state.mustRoll
          ? <Button variant="primary" onClick={() => send({ type: 'rollDice' })}>{actor.inJail ? 'Roll for doubles' : state.doublesInARow > 0 ? 'Roll again' : 'Roll dice'}</Button>
          : <Button variant="primary" onClick={() => send({ type: 'endTurn' })}>End turn</Button>}
        {actor.inJail && state.mustRoll && (
          <>
            <Button disabled={actor.cash < data.bank.jailFine} onClick={() => send({ type: 'payJailFine' })}>Pay {euro(data.bank.jailFine)}</Button>
            {actor.jailCards.length > 0 && <Button onClick={() => send({ type: 'useJailCard' })}>Use jail card</Button>}
          </>
        )}
        {canBuild && <Button onClick={() => onOpenTile(tile.id)}>Build in {tile.name}</Button>}
      </div>
    );
  }
}

/** Lets someone who is watching a player in debt offer exactly what is missing. */
function LendButton({ session, meId }: { session: Session; meId: string }) {
  const { state } = session.game;
  const debt = state.debts[0];
  if (state.phase.type !== 'debt' || !debt) return null;
  const debtor = playerById(state, debt.debtorId);
  const amount = debt.amount - debtor.cash;
  const move: Move = { type: 'offerLoan', lenderId: meId, borrowerId: debtor.id, amount, collateralTileId: null };
  const open = state.offers.some((offer) => offer.kind === 'loan' && offer.lenderId === meId && offer.borrowerId === debtor.id);
  if (amount <= 0 || open || whyNot(session.game, meId, move) !== null) return null;
  return <Button onClick={() => session.send(meId, move)}>Offer to lend {debtor.name} {euro(amount)}</Button>;
}

function Situation({ game }: { game: Game }) {
  const { data, state } = game;
  const { phase } = state;
  const actor = playerToAct(state);
  if (phase.type === 'debt') {
    const { amount, reason, creditorId } = state.debts[0]!;
    const to = creditorId === null ? 'the Bank' : playerById(state, creditorId).name;
    return <p><strong className="text-danger">{actor.name} owes {to} {euro(amount)}</strong> for {reason.replace(/^rent for/, 'rent in')} and has {euro(actor.cash)}.</p>;
  }
  if (phase.type === 'auction') {
    const tile = propertyById(game, phase.tileId);
    const leader = phase.highBidderId && playerById(state, phase.highBidderId).name;
    return (
      <p>
        <strong>{tile.name}</strong> is up for auction. Usual price {euro(tile.price)}.<br />
        {leader ? <>{leader} leads with <strong>{euro(phase.highBid)}</strong>.</> : 'No bids yet.'}
      </p>
    );
  }
  const tile = tileUnder(game, actor);
  if (phase.type === 'buyDecision') return <p>{tile.name} is for sale.</p>;
  if (actor.inJail) {
    if (!state.mustRoll) return <p>{state.doublesInARow === 3 && 'Three doubles in a row. '}Sent to jail.</p>;
    const left = MAX_JAIL_ROLLS - actor.failedJailRolls;
    const chances = left === 1 ? '1 chance' : `${left} chances`;
    const fine = euro(data.bank.jailFine);
    if (actor.failedJailRolls === 0) return <p>In jail. {chances} to roll doubles before paying {fine}.</p>;
    return <p>No doubles. {chances} left before paying {fine}.</p>;
  }
  if (state.leftJail) return <p><strong>{actor.name} is out of jail</strong> and moves on the next turn.</p>;
  if (state.mustRoll && state.doublesInARow > 0) {
    return (
      <p>
        <strong>Doubles{state.doublesInARow > 1 && ' again'}!</strong> {actor.name} stays on {tile.name} and rolls again.
        {state.doublesInARow > 1 && ' A third time means jail.'}
      </p>
    );
  }
  return (
    <p>
      On {tile.name}{tile.type === 'street' && isPledged(state, tile.id) && ', a guarantee for a loan'}.
    </p>
  );
}
