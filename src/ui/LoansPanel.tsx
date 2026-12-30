import { useState } from 'react';
import {
  activePlayers, availableCredit, creditLimit, isPledged, maxBankLoan, playerById, propertiesOf, propertyById, totalBankDebt,
} from '../engine';
import { euro } from './format';
import { AmountForm, Button, Field, inputClass, PlayerSelect, Row } from './parts';
import { useActor, viewerOf, whyNot, type Session } from './session';

export function LoansPanel({ session }: { session: Session }) {
  const { state } = session.game;
  const [playerId, setPlayerId] = useActor(session);
  return (
    <div className="space-y-5">
      {session.meId === null && <PlayerSelect label="Whose loans?" state={state} value={playerId} onChange={setPlayerId} />}
      {/* The key empties the fields when the player changes. */}
      <Loans key={playerId} session={session} playerId={playerId} />
    </div>
  );
}

function Loans({ session, playerId }: { session: Session; playerId: string }) {
  const { game } = session;
  const { state } = game;
  const viewer = playerById(state, playerId);
  const [borrowing, setBorrowing] = useState('');
  const [repaying, setRepaying] = useState('');
  const debt = totalBankDebt(viewer);
  const maxLoan = maxBankLoan(game, viewer.id);
  const amount = Number(borrowing);

  const borrowProblem = maxLoan > 0
    ? whyNot(game, viewer.id, { type: 'borrow', amount: 1 })
    : creditLimit(game, viewer.id) === 0 ? 'Own a property first. Your limit is what your properties cost.'
    : availableCredit(game, viewer.id) === 0 ? 'You have used all your credit.'
    : 'The Bank has nothing left to lend right now.';
  const repayProblem = viewer.cash > 0 ? whyNot(game, viewer.id, { type: 'repayBank', amount: 1 }) : 'You have no cash.';

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h3 className="font-bold">Bank loan for {viewer.name}</h3>
        <dl>
          <Row label="Credit limit">{euro(creditLimit(game, viewer.id))}</Row>
          <Row label="Can borrow now">{euro(maxLoan)}</Row>
          <Row label="Borrowed">{euro(viewer.bankPrincipalOwed)}</Row>
          <Row label="Interest owed">{euro(viewer.bankInterestOwed)}</Row>
        </dl>
        <AmountForm
          label="Borrow" action="Borrow" value={borrowing} onChange={setBorrowing} max={borrowProblem ? 0 : maxLoan} problem={borrowProblem}
          hint={amount > 0 ? `You will owe ${euro(amount + Math.ceil(amount / 10))}, including 10% interest.` : '10% interest once, no deadline.'}
          onSubmit={async (principal) => { if (await session.send(viewer.id, { type: 'borrow', amount: principal })) setBorrowing(''); }}
        />
        {debt > 0 && (
          <AmountForm
            label="Repay the Bank" action="Repay" value={repaying} onChange={setRepaying}
            max={repayProblem ? 0 : Math.min(debt, viewer.cash)} problem={repayProblem} hint="Interest is paid first."
            onSubmit={async (repaid) => { if (await session.send(viewer.id, { type: 'repayBank', amount: repaid })) setRepaying(''); }}
          />
        )}
        {state.phase.type !== 'gameOver' && <p className="text-sm text-muted">You can borrow and repay at any time, even when it is not your turn.</p>}
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="font-bold">Loans between players</h3>
        {state.p2pLoans.length === 0 && <p className="text-sm text-muted">No open loans. They cost no interest and have no deadline.</p>}
        <ul className="space-y-3">
          {state.p2pLoans.map((loan) => (
            <li key={loan.id} className="space-y-2 rounded-md border border-line bg-white p-3">
              <p>
                <strong>{playerById(state, loan.borrowerId).name}</strong> owes <strong>{playerById(state, loan.lenderId).name}</strong>{' '}
                {euro(loan.remainingAmount)}
                {loan.collateralTileId && <span className="block text-sm text-muted">Guarantee: {propertyById(game, loan.collateralTileId).name}</span>}
              </p>
              {loan.borrowerId === viewer.id && <RepayPlayer session={session} playerId={viewer.id} loanId={loan.id} remaining={loan.remainingAmount} />}
            </li>
          ))}
        </ul>
        {activePlayers(state).length > 1 && <LoanOfferForm session={session} playerId={viewer.id} />}
      </section>
    </div>
  );
}

function RepayPlayer({ session, playerId, loanId, remaining }: { session: Session; playerId: string; loanId: string; remaining: number }) {
  const [value, setValue] = useState('');
  const viewer = playerById(session.game.state, playerId);
  const problem = viewer.cash > 0 ? whyNot(session.game, viewer.id, { type: 'repayPlayer', loanId, amount: 1 }) : 'You have no cash.';
  return (
    <AmountForm
      label="Repay" action="Repay" value={value} onChange={setValue} max={problem ? 0 : Math.min(viewer.cash, remaining)} problem={problem}
      onSubmit={async (amount) => { if (await session.send(viewer.id, { type: 'repayPlayer', loanId, amount })) setValue(''); }}
    />
  );
}

/** A loan between two players. For a player who is short of cash it only asks: the richest player first, for what is missing. */
export function LoanOfferForm({ session, playerId = viewerOf(session), short = 0 }: { session: Session; playerId?: string; short?: number }) {
  const { game } = session;
  const { state } = game;
  const viewer = playerById(state, playerId);
  const others = activePlayers(state).filter((player) => player.id !== viewer.id);
  if (short > 0) others.sort((a, b) => b.cash - a.cash);
  const [asking, setAsking] = useState(true);
  const [chosenId, setChosenId] = useState('');
  /** Null until the player types, so the amount follows what is still missing. */
  const [typed, setTyped] = useState<string | null>(null);
  const [guarantee, setGuarantee] = useState('');
  const other = others.find((player) => player.id === chosenId) ?? others[0];
  if (!other) return null;
  const value = typed ?? String(Math.min(short, other.cash) || '');

  const lender = asking ? other : viewer;
  const borrower = asking ? viewer : other;
  const pledgeable = propertiesOf(game, borrower.id).filter((tile) => !isPledged(state, tile.id));
  const collateralTileId = pledgeable.some((tile) => tile.id === guarantee) ? guarantee : null;
  const amount = Number(value);
  const problem = value === '' ? null
    : whyNot(game, viewer.id, { type: 'offerLoan', lenderId: lender.id, borrowerId: borrower.id, amount, collateralTileId });

  return (
    <form
      className="@container space-y-3 rounded-md border border-line p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await session.send(viewer.id, { type: 'offerLoan', lenderId: lender.id, borrowerId: borrower.id, amount, collateralTileId })) {
          setTyped(null);
          setGuarantee('');
        }
      }}
    >
      <h4 className="font-semibold">{short > 0 ? 'Ask another player for a loan' : 'New loan'}</h4>
      {short === 0 && (
        <Field label={`${viewer.name} wants to`}>
          {(id) => (
            <select id={id} className={inputClass} value={asking ? 'ask' : 'lend'} onChange={(event) => setAsking(event.target.value === 'ask')}>
              <option value="ask">borrow from</option>
              <option value="lend">lend to</option>
            </select>
          )}
        </Field>
      )}
      <div className="grid gap-3 @md:grid-cols-2">
        <Field label="Player">
          {(id) => (
            <select id={id} className={inputClass} value={other.id} onChange={(event) => setChosenId(event.target.value)}>
              {others.map((player) => <option key={player.id} value={player.id}>{player.name} ({euro(player.cash)})</option>)}
            </select>
          )}
        </Field>
        <Field label="Amount">
          {(id) => (
            <input id={id} type="number" inputMode="numeric" min={1} step={1} placeholder="€" className={inputClass} value={value} onChange={(event) => setTyped(event.target.value)} />
          )}
        </Field>
      </div>
      <Field label="Guarantee" hint="The lender gets this property if the borrower goes bankrupt. It cannot be sold until the loan is repaid.">
        {(id) => (
          <select id={id} className={inputClass} value={collateralTileId ?? ''} onChange={(event) => setGuarantee(event.target.value)}>
            <option value="">None</option>
            {pledgeable.map((tile) => <option key={tile.id} value={tile.id}>{tile.name}</option>)}
          </select>
        )}
      </Field>
      {problem && <p className="text-sm text-danger">{problem}</p>}
      <Button type="submit" variant={short > 0 ? 'plain' : 'primary'} disabled={value === '' || !!problem}>
        {short > 0 ? 'Ask' : 'Send to'} {other.name}
      </Button>
    </form>
  );
}
