import { useState } from 'react';
import { activePlayers, playerById } from '../engine';
import { euro } from './format';
import { AmountForm, Button, Dialog, Field, inputClass } from './parts';
import { viewerOf, whyNot, type Move, type Session } from './session';

/** The Get Out of Jail Free cards of the player using this screen. The button to use one is in the ActionPanel. */
export function JailCards({ session }: { session: Session }) {
  const { data, state } = session.game;
  const [selling, setSelling] = useState(false);
  if (state.phase.type === 'gameOver') return null;
  const { id: holderId, jailCards } = playerById(state, viewerOf(session));
  if (jailCards.length === 0) return null;
  return (
    <section aria-label="Your Get Out of Jail Free cards" className="flex items-center gap-4 rounded-lg bg-panel p-4">
      <div className="flex shrink-0">
        {jailCards.map((cardId) => (
          <div
            key={cardId}
            className="w-34 -rotate-4 overflow-hidden rounded-md border border-line bg-white text-center shadow-lg not-first:-ml-24 not-first:rotate-3"
          >
            <p className="bg-accent py-0.5 text-sm font-semibold">{data.cards.chance.some((card) => card.id === cardId) ? 'Chance' : 'Community Chest'}</p>
            <p className="px-3 py-3 text-lg leading-tight font-bold text-balance">Get Out of Jail Free</p>
          </div>
        ))}
      </div>
      <div className="min-w-0 space-y-2">
        <p className="text-sm text-pretty">A card works once, when you are in jail. You can also sell it.</p>
        <Button onClick={() => setSelling(true)}>Sell card</Button>
      </div>
      {selling && <SellDialog session={session} sellerId={holderId} onClose={() => setSelling(false)} />}
    </section>
  );
}

/** Offers a trade of one card for cash. */
function SellDialog({ session, sellerId, onClose }: { session: Session; sellerId: string; onClose: () => void }) {
  const { game } = session;
  const others = activePlayers(game.state).filter((player) => player.id !== sellerId);
  const [chosenId, setChosenId] = useState('');
  const [price, setPrice] = useState('');
  const buyer = others.find((player) => player.id === chosenId) ?? others[0]!;
  const offer = (cash: number): Move => ({
    type: 'offerTrade', toId: buyer.id,
    give: { cash: 0, tileIds: [], jailCards: 1 }, get: { cash, tileIds: [], jailCards: 0 },
  });
  return (
    <Dialog title="Sell your Get Out of Jail Free card" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Sell to">
          {(id) => (
            <select id={id} className={inputClass} value={buyer.id} onChange={(event) => setChosenId(event.target.value)}>
              {others.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
          )}
        </Field>
        <AmountForm
          label="Your price" value={price} onChange={setPrice} max={buyer.cash} quick={[10, 25, 50]} action="Offer" variant="primary"
          problem={whyNot(game, sellerId, offer(1))}
          hint={`${buyer.name} has ${euro(buyer.cash)}, and has to accept before this turn ends.`}
          onSubmit={async (cash) => { if (await session.send(sellerId, offer(cash))) onClose(); }}
        />
      </div>
    </Dialog>
  );
}
