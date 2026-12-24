import { useState } from 'react';
import type { StreetTile } from '../data/schema';
import {
  bankCash, buildingSellPrice, deedBuyback, holdingOf, HOTEL_LEVEL, isPledged, playerById, propertyById, type Player,
} from '../engine';
import { euro, levelName } from './format';
import { Button, Dialog, PlayerDot, Row } from './parts';
import { canControl, viewerOf, whyNot, type Move, type Session } from './session';

/** Warns before a sale the Bank cannot fully pay for. */
function shortWarning(value: number, cash: number): string | null {
  return cash < value ? `The Bank is almost empty and can only pay ${euro(cash)}.` : null;
}

export function PropertyDialog({ session, tileId, onClose }: { session: Session; tileId: string; onClose: () => void }) {
  const { game } = session;
  const { state, data } = game;
  const tile = propertyById(game, tileId);
  const { ownerId, level } = holdingOf(state, tileId);
  const owner = ownerId ? playerById(state, ownerId) : null;
  const viewerId = viewerOf(session);
  const isMine = ownerId !== null && ownerId === viewerId && canControl(session, ownerId);
  // On a shared screen everyone can build, not only the player whose turn it is.
  const canBuild = owner !== null && canControl(session, owner.id) && state.phase.type !== 'gameOver';
  const buyback = deedBuyback(game, tile);
  const sellProblem = isMine ? whyNot(game, viewerId, { type: 'sellDeed', tileId }) : null;

  return (
    <Dialog title={tile.name} subtitle={tile.type === 'street' ? tile.street : undefined} onClose={onClose}>
      <div className="space-y-5">
        {tile.type === 'street' && <div className="h-3 rounded-full border border-muted/40" style={{ backgroundColor: data.board.groupColors[tile.group] }} />}
        <p className="flex items-center gap-2">
          {owner ? <><PlayerDot state={state} playerId={owner.id} />Owned by {owner.name}</> : `For sale at ${euro(tile.price)}`}
        </p>
        {isPledged(state, tileId) && <p className="text-danger">This is a guarantee for a loan, so it cannot be sold or traded.</p>}

        {/* Building and selling close the window, so you can see it happen on the board. */}
        {canBuild && tile.type === 'street' && level < HOTEL_LEVEL && <Upgrade key={level} session={session} tile={tile} owner={owner} onDone={onClose} />}

        {tile.type === 'street' && (
          <table className="w-full tabular-nums">
            <thead className="text-sm text-muted"><tr><th scope="col" className="py-1 text-left font-medium">Buildings</th><th scope="col" className="text-right font-medium">Rent</th></tr></thead>
            <tbody>
              {tile.rents.map((rent, index) => (
                <tr key={index} className={`border-t border-line ${owner && index === level ? 'bg-accent/40' : ''}`}>
                  <th scope="row" className="px-2 py-1 text-left font-normal">{levelName(index)}</th>
                  <td className="px-2 text-right">{euro(rent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <dl>
          {tile.type === 'station' && data.board.stationRents.map((rent, index) => <Row key={index} label={`Rent with ${index + 1} owned`}>{euro(rent)}</Row>)}
          {tile.type === 'utility' && data.board.utilityMultipliers.map((times, index) => <Row key={index} label={`Rent with ${index + 1} owned`}>{times} × dice</Row>)}
          <Row label="Price">{euro(tile.price)}</Row>
          {tile.type === 'street' && <Row label="Each building level">{euro(tile.houseCost)}</Row>}
        </dl>
        {tile.type === 'street' && <p className="text-sm text-muted">Rent doubles on empty streets when one player owns the whole color.</p>}

        {isMine && tile.type === 'street' && level > 0 && <SellBuildings session={session} tile={tile} onDone={onClose} />}
        {isMine && level === 0 && (
          <section className="space-y-2 border-t border-line pt-4">
            <Button variant="danger" disabled={!!sellProblem} onClick={async () => { if (await session.send(viewerId, { type: 'sellDeed', tileId })) onClose(); }}>
              Sell to the Bank for {euro(buyback)}
            </Button>
            <p className="text-sm text-muted">{sellProblem ?? shortWarning(buyback, bankCash(state)) ?? 'It goes back on sale for everyone.'}</p>
          </section>
        )}
      </div>
    </Dialog>
  );
}

function Upgrade({ session, tile, owner, onDone }: { session: Session; tile: StreetTile; owner: Player; onDone: () => void }) {
  const { state } = session.game;
  const { level } = holdingOf(state, tile.id);
  const [target, setTarget] = useState(level + 1);
  const levels = target - level;
  const move: Move = { type: 'build', tileId: tile.id, levels };
  const problem = whyNot(session.game, owner.id, move);
  return (
    <section className="space-y-3 border-y border-line py-4">
      <h3 className="font-bold">Build up to</h3>
      <div role="radiogroup" aria-label="Build up to" className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((option) => (
          <label
            key={option}
            className={`grid min-h-11 place-items-center rounded-md border text-sm font-semibold has-focus-visible:outline-3 ${
              option <= level ? 'border-line bg-board text-muted' : option === target ? 'border-ink bg-accent' : 'cursor-pointer border-line bg-white hover:border-muted'}`}
          >
            <input type="radio" name="level" className="sr-only" disabled={option <= level} checked={option === target} onChange={() => setTarget(option)} />
            {levelName(option)}
          </label>
        ))}
      </div>
      <Button variant="primary" disabled={!!problem} onClick={async () => { if (await session.send(owner.id, move)) onDone(); }}>
        Build for {euro(levels * tile.houseCost)}
      </Button>
      <p className="text-sm text-muted">
        {problem ?? `Rent goes from ${euro(tile.rents[level]!)} to ${euro(tile.rents[target]!)}. ${session.meId ? 'You have' : `${owner.name} has`} ${euro(owner.cash)}.`}{' '}
        The Bank has {state.bank.houses} houses and {state.bank.hotels} hotels.
      </p>
    </section>
  );
}

function SellBuildings({ session, tile, onDone }: { session: Session; tile: StreetTile; onDone: () => void }) {
  const { game } = session;
  const viewerId = viewerOf(session);
  const { level } = holdingOf(game.state, tile.id);
  const options = level === 1 ? [1] : [1, level];
  const problems = options.map((levels) => whyNot(game, viewerId, { type: 'sellBuildings', tileId: tile.id, levels }));
  return (
    <section className="space-y-2 border-t border-line pt-4">
      <h3 className="font-bold">Sell buildings</h3>
      <div className="flex flex-wrap gap-2">
        {options.map((levels, index) => (
          <Button
            key={levels} disabled={!!problems[index]}
            onClick={async () => { if (await session.send(viewerId, { type: 'sellBuildings', tileId: tile.id, levels })) onDone(); }}
          >
            {levels === level ? 'Sell all' : 'Sell one level'} for {euro(buildingSellPrice(tile, levels))}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted">
        {problems.find(Boolean) ?? shortWarning(buildingSellPrice(tile, level), bankCash(game.state)) ?? 'The Bank pays half of what they cost.'}
      </p>
    </section>
  );
}
