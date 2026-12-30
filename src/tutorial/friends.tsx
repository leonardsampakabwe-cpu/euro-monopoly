import { useState, type ReactNode } from 'react';
import type { OnlineGame } from '../online/useOnlineGame';
import { OnlineHome } from '../ui/OnlineScreens';
import { Button } from '../ui/parts';
import { cssColor, PieceDisc, PiecePicker } from '../ui/pieces';
import { nameOf, SPOT } from './story';
import { useDirector, useView } from './useShow';

// The screens for starting a game with friends. Pressing a button here only answers Rex. Nothing goes online.

const CODE = 'TYREX';
/** Where the game is online. The tour also runs in places that friends cannot open. */
const GAME = 'euro-monopoly.onrender.com';

/** A browser window around a screen of the game. */
function Window({ children, address = '' }: { children: ReactNode; address?: string }) {
  return (
    <div className="w-[30rem] max-w-full overflow-hidden rounded-2xl bg-panel shadow-2xl">
      <p className="truncate bg-line px-4 py-2 text-sm">{GAME}{address}</p>
      <div className="p-5">{children}</div>
    </div>
  );
}

export function HomeScreen() {
  const show = useDirector();
  return (
    <Window>
      <h2 className="mb-2 text-4xl font-bold">Euro Monopoly</h2>
      <p className="mb-6 text-lg">Buy cities, build houses and hotels, and play the stock market. 2 to 8 players.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" className="tour-shine" onClick={() => show.answer('online')}>Play online</Button>
        <Button onClick={() => show.answer('here')}>Play on this computer</Button>
      </div>
    </Window>
  );
}

/** The real screen of the game, with a game behind it that never goes online. */
export function NameScreen() {
  const show = useDirector();
  const stillToDo = async () => undefined;
  const online = {
    error: null, lastSeat: null, connected: true, rejoin: stillToDo, join: stillToDo, create: async () => show.answer('create'),
  } as unknown as OnlineGame;
  return <Window><div className="tour-real"><OnlineHome online={online} onBack={() => {}} /></div></Window>;
}

const guestsOf = [{ name: 'Zoe', color: 'purple' }, { name: 'Bruno', color: 'blue' }] as const;

export function RoomScreen({ guests, step }: { guests: number; step: 'copy' | 'wait' | 'start' }) {
  const show = useDirector();
  const piece = useView((view) => view.piece);
  const others = (['car', 'balloon', 'penguin'] as const).filter((other) => other !== piece);
  const players = [{ name: 'You', color: 'red' as const, piece }, ...guestsOf.slice(0, guests).map((guest, index) => ({ ...guest, piece: others[index]! }))];
  return (
    <Window address={`/?room=${CODE}`}>
      <h2 className="text-lg font-semibold">Room code</h2>
      <p className="text-5xl font-bold tracking-wide">{CODE}</p>
      <Button className={`mt-3 ${step === 'copy' ? 'tour-shine' : ''}`} onClick={() => show.answer('copy')}>{step === 'copy' ? 'Copy invite link' : 'Link copied'}</Button>
      <h3 className="mt-5 mb-1 text-lg font-bold">Players ({players.length} of 8)</h3>
      <ul className="min-h-46 divide-y divide-line border-y border-line">
        {players.map((player, index) => (
          <li key={player.name} className={`flex items-center gap-3 py-2 text-lg font-semibold ${index > 0 ? 'tour-pop' : ''}`}>
            <PieceDisc piece={player.piece} color={cssColor(player.color)} className="size-11" />
            <span className="flex-1">{player.name}</span>
            {index === 0 && <span className="font-normal text-muted">Host</span>}
          </li>
        ))}
      </ul>
      <Button
        variant="primary" className={`mt-4 ${step === 'start' ? 'tour-shine' : ''}`} disabled={step !== 'start'} onClick={() => show.answer('start')}
      >
        Start the game
      </Button>
    </Window>
  );
}

/** The phone of a friend, with the message and the button to join. */
export function FriendJoins() {
  return (
    <div className="tour-swing w-72 rounded-[2.5rem] border-[10px] border-ink bg-board p-4 shadow-2xl">
      <p className="mb-3 text-center font-bold">Zoe’s phone</p>
      <p className="tour-pop ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-gain px-4 py-2 text-lg text-white">Come and play! I will buy {nameOf(SPOT.dearest)} first.</p>
      <p className="tour-pop tour-second mt-2 ml-auto w-fit max-w-[90%] rounded-2xl rounded-tr-sm bg-gain px-4 py-2 break-all text-white underline">{GAME}/?room={CODE}</p>
      <p className="tour-pop tour-third mt-3 w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-2 text-lg">No way. {nameOf(SPOT.dearest)} is mine!</p>
      <div className="tour-pop tour-fourth mt-5 rounded-2xl bg-white p-4">
        <p className="text-sm font-medium">Your name</p>
        <p className="mb-3 rounded-md border border-line px-3 py-1.5">Zoe</p>
        <p className="rounded-md bg-accent py-2 text-center font-semibold">Join room</p>
      </div>
    </div>
  );
}

export function PieceScreen() {
  const show = useDirector();
  const piece = useView((view) => view.piece);
  const [picked, setPicked] = useState(false);
  return (
    <Window address={`/?room=${CODE}`}>
      <PiecePicker
        label="Your piece" seat={0} players={[{ name: 'You', piece, color: 'red' }]}
        onPick={(next) => {
          if (picked) return;
          setPicked(true);
          show.choosePiece(next);
          setTimeout(() => show.answer('picked'), 500);
        }}
      />
    </Window>
  );
}
