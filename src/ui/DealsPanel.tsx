import { useState } from 'react';
import {
  activePlayers, describeSide, holdingOf, isPledged, playerById, propertiesOf, propertyById, type Game, type Offer, type Player,
  type TradeSide,
} from '../engine';
import { euro, levelName } from './format';
import { Button, Field, inputClass, PlayerDot } from './parts';
import { canControl, viewerOf, whyNot, type Session } from './session';

function OfferText({ game, offer }: { game: Game; offer: Offer }) {
  const name = (id: string) => <strong>{playerById(game.state, id).name}</strong>;
  if (offer.kind === 'loan') {
    const guarantee = offer.collateralTileId && propertyById(game, offer.collateralTileId).name;
    return <p>{name(offer.lenderId)} lends {name(offer.borrowerId)} {euro(offer.amount)}{guarantee ? `, with ${guarantee} as a guarantee` : ', with no guarantee'}.</p>;
  }
  return <p>{name(offer.fromId)} gives {describeSide(game, offer.give)}. {name(offer.toId)} gives {describeSide(game, offer.get)}.</p>;
}

/** Open offers. Always visible above the tabs, because they need an answer before the turn ends. */
export function Offers({ session }: { session: Session }) {
  const { game } = session;
  const offers = game.state.offers.filter((offer) => canControl(session, offer.toId) || canControl(session, offer.fromId));
  if (offers.length === 0) return null;
  return (
    <section aria-label="Open offers" aria-live="polite" className="space-y-2">
      {offers.map((offer) => {
        const problem = whyNot(game, offer.toId, { type: 'acceptOffer', offerId: offer.id });
        const answerer = playerById(game.state, offer.toId);
        const canAnswer = canControl(session, offer.toId);
        return (
          <div key={offer.id} className="space-y-2 rounded-lg border-2 border-accent-deep bg-panel p-3">
            <OfferText game={game} offer={offer} />
            {problem && <p className="text-sm text-danger">{problem}</p>}
            <div className="flex flex-wrap gap-2">
              {canAnswer && (
                <Button variant="primary" disabled={!!problem} onClick={() => session.send(offer.toId, { type: 'acceptOffer', offerId: offer.id })}>
                  {session.meId ? 'Accept' : `${answerer.name} accepts`}
                </Button>
              )}
              <Button onClick={() => session.send(canAnswer ? offer.toId : offer.fromId, { type: 'cancelOffer', offerId: offer.id })}>
                {canAnswer ? 'Decline' : 'Take back'}
              </Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

const emptySide: TradeSide = { cash: 0, tileIds: [], jailCards: 0 };

function SideForm({ game, player, side, onChange }: {
  game: Game; player: Player; side: TradeSide; onChange: (side: TradeSide) => void;
}) {
  const owned = propertiesOf(game, player.id);
  return (
    <fieldset className="space-y-2 rounded-md border border-line p-3">
      <legend className="flex items-center gap-2 px-1 font-semibold"><PlayerDot state={game.state} playerId={player.id} className="size-8" />{player.name} gives</legend>
      <Field label="Cash" hint={`Has ${euro(player.cash)}`}>
        {(id) => (
          <input
            id={id} type="number" inputMode="numeric" min={0} max={player.cash} step={1} placeholder="€0" className={inputClass}
            value={side.cash || ''} onChange={(event) => onChange({ ...side, cash: Number(event.target.value) })}
          />
        )}
      </Field>
      {owned.map((tile) => {
        const pledged = isPledged(game.state, tile.id);
        const { level } = holdingOf(game.state, tile.id);
        return (
          <label key={tile.id} className={`flex min-h-8 items-center gap-2 pointer-coarse:min-h-11 ${pledged ? 'text-muted' : ''}`}>
            <input
              type="checkbox" className="size-4 accent-table" disabled={pledged} checked={side.tileIds.includes(tile.id)}
              onChange={(event) => onChange({
                ...side, tileIds: event.target.checked ? [...side.tileIds, tile.id] : side.tileIds.filter((id) => id !== tile.id),
              })}
            />
            <span>{tile.name}{level > 0 && `, ${levelName(level).toLowerCase()}`}{pledged && ' (guarantee for a loan)'}</span>
          </label>
        );
      })}
      {player.jailCards.length > 0 && (
        <Field label="Get Out of Jail Free cards">
          {(id) => (
            <select id={id} className={inputClass} value={side.jailCards} onChange={(event) => onChange({ ...side, jailCards: Number(event.target.value) })}>
              {Array.from({ length: player.jailCards.length + 1 }, (_, count) => <option key={count}>{count}</option>)}
            </select>
          )}
        </Field>
      )}
    </fieldset>
  );
}

export function DealsPanel({ session }: { session: Session }) {
  const { game } = session;
  const viewer = playerById(game.state, viewerOf(session));
  const others = activePlayers(game.state).filter((player) => player.id !== viewer.id);
  const [chosenId, setChosenId] = useState('');
  const [give, setGive] = useState(emptySide);
  const [get, setGet] = useState(emptySide);
  const other = others.find((player) => player.id === chosenId) ?? others[0];
  if (!other) return <p className="text-muted">There is nobody left to trade with.</p>;

  const started = [give, get].some((side) => side.cash !== 0 || side.tileIds.length > 0 || side.jailCards > 0);
  const problem = started ? whyNot(game, viewer.id, { type: 'offerTrade', toId: other.id, give, get }) : null;
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await session.send(viewer.id, { type: 'offerTrade', toId: other.id, give, get })) {
          setGive(emptySide);
          setGet(emptySide);
        }
      }}
    >
      <Field label="Trade with">
        {(id) => (
          <select id={id} className={inputClass} value={other.id} onChange={(event) => { setChosenId(event.target.value); setGet(emptySide); }}>
            {others.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
          </select>
        )}
      </Field>
      <SideForm game={game} player={viewer} side={give} onChange={setGive} />
      <SideForm game={game} player={other} side={get} onChange={setGet} />
      {problem && <p className="text-sm text-danger">{problem}</p>}
      <Button type="submit" variant="primary" disabled={!started || !!problem}>Offer to {other.name}</Button>
      <p className="text-sm text-muted">Offers end when the turn ends.</p>
    </form>
  );
}
