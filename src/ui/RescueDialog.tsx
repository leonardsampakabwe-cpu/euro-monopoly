import { useState, type ReactNode } from 'react';
import { buildingSellPrice, playerById, propertyById, rescueOptions } from '../engine';
import { Offers } from './DealsPanel';
import { euro, levelName } from './format';
import { LoanOfferForm } from './LoansPanel';
import { AmountForm, Button, Dialog, Row } from './parts';
import type { Move, Session } from './session';

/** Something that can be turned into cash. */
function Source({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line py-2">
      <span>{name}{note && <span className="block text-sm text-muted">{note}</span>}</span>
      <span className="flex flex-wrap gap-2">{children}</span>
    </li>
  );
}

/** Every way to raise cash when a player cannot pay, on one screen. */
export function RescueDialog({ session, playerId, onClose, onTrade }: {
  session: Session; playerId: string; onClose: () => void; onTrade: () => void;
}) {
  const { game } = session;
  const { state } = game;
  const debt = state.debts[0]!;
  const player = playerById(state, playerId);
  const options = rescueOptions(game, playerId);
  const short = Math.max(0, debt.amount - player.cash);
  /** Null until the player types, so the amount follows what is still missing. */
  const [loan, setLoan] = useState<string | null>(null);
  const send = (move: Move) => session.send(playerId, move);
  const canSave = options.mostCash >= debt.amount;
  const to = debt.creditorId ? playerById(state, debt.creditorId).name : 'the Bank';
  const deedValue = (tileId: string) => options.deeds.find((deed) => deed.tileId === tileId)?.value;

  return (
    <Dialog title={`${player.name} has to pay ${euro(debt.amount)}`} onClose={onClose} wide>
      <div className="space-y-5">
        <dl className="rounded-md bg-board px-4 py-2">
          <Row label={`Owed to ${to} (${debt.reason})`}>{euro(debt.amount)}</Row>
          <Row label="Cash">{euro(player.cash)}</Row>
          <Row label="Still short"><span className={short ? 'text-danger' : 'text-gain'}>{euro(short)}</span></Row>
        </dl>
        {short > 0 && (
          <p>{canSave
            ? `You can save this: borrowing and selling everything below brings you to ${euro(options.mostCash)} in cash.`
            : `Even borrowing and selling everything below, you reach only ${euro(options.mostCash)}. Another player could still help you.`}</p>
        )}
        {/* The window covers the usual place for offers. */}
        <Offers session={session} />

        <AmountForm
          label="Borrow from the Bank" action="Borrow" max={options.maxBankLoan}
          value={loan ?? String(Math.min(short, options.maxBankLoan) || '')} onChange={setLoan}
          hint={options.maxBankLoan > 0 ? `Up to ${euro(options.maxBankLoan)}. 10% interest, no deadline. Borrow before you sell properties.` : 'No credit available.'}
          onSubmit={async (amount) => { if (await send({ type: 'borrow', amount })) setLoan(null); }}
        />
        {short > 0 && <LoanOfferForm session={session} short={short} />}

        <ul className="border-b border-line">
          {options.sharesValue > 0 && (
            <Source name="Shares"><Button onClick={() => send({ type: 'sellShares', shares: 'all' })}>Sell all for {euro(options.sharesValue)}</Button></Source>
          )}
          {options.buildings.map(({ tileId, levels, value }) => {
            const tile = propertyById(game, tileId);
            const deed = deedValue(tileId);
            return (
              <Source
                key={tileId} name={`${tile.name}: ${levelName(levels).toLowerCase()}`}
                note={deed === undefined ? undefined : `Without buildings the property sells for ${euro(deed)}`}
              >
                {levels > 1 && tile.type === 'street' && (
                  <Button onClick={() => send({ type: 'sellBuildings', tileId, levels: 1 })}>Sell one level for {euro(buildingSellPrice(tile, 1))}</Button>
                )}
                <Button onClick={() => send({ type: 'sellBuildings', tileId, levels })}>{levels > 1 ? 'Sell all' : 'Sell'} for {euro(value)}</Button>
              </Source>
            );
          })}
          {options.deeds.filter(({ tileId }) => options.buildings.every((built) => built.tileId !== tileId)).map(({ tileId, value }) => (
            <Source key={tileId} name={propertyById(game, tileId).name}>
              <Button onClick={() => send({ type: 'sellDeed', tileId })}>Sell property for {euro(value)}</Button>
            </Source>
          ))}
          <Source name="Trade with another player" note="Swap a property or a jail card for cash"><Button onClick={onTrade}>Offer a trade</Button></Source>
        </ul>

        {/* Stays in view, however long the list is. */}
        <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-panel px-5 py-3">
          <Button variant="primary" disabled={short > 0} onClick={() => send({ type: 'payDebt' })}>Pay {euro(debt.amount)}</Button>
          <p className="text-sm" role="status">{short > 0 ? `${euro(short)} still missing` : 'You have enough now.'}</p>
          {!canSave && <Button variant="danger" className="ml-auto" onClick={() => send({ type: 'declareBankruptcy' })}>Go bankrupt</Button>}
        </div>
      </div>
    </Dialog>
  );
}
