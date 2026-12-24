import { useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS } from '../engine';
import type { RoomView, Seat } from '../online/protocol';
import { invitedTo, type OnlineGame } from '../online/useOnlineGame';
import { OpeningMoney } from './OpeningMoney';
import { Button, Field, inputClass } from './parts';
import { ColorPicker, cssColor, PieceDisc, PiecePicker } from './pieces';
import { SettingsForm } from './SettingsForm';

export function OnlineHome({ online, onBack }: { online: OnlineGame; onBack: () => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState(invitedTo);
  const [busy, setBusy] = useState(false);
  const { lastSeat } = online;
  const goBackFirst = !!lastSeat && (invitedTo === '' || invitedTo === lastSeat.code);
  const run = async (request: () => Promise<unknown>) => {
    setBusy(true);
    await request();
    setBusy(false);
  };
  const hasName = name.trim() !== '';
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Play online</h1>
      {online.error && <p role="alert" className="rounded-md border border-danger px-3 py-2 text-danger">{online.error}</p>}
      {lastSeat && (
        <Button variant={goBackFirst ? 'primary' : 'plain'} className="w-full" disabled={busy} onClick={() => run(online.rejoin)}>
          Go back to room {lastSeat.code} as {lastSeat.name}
        </Button>
      )}
      <Field label="Your name">
        {(id) => <input id={id} className={inputClass} maxLength={20} autoComplete="nickname" value={name} onChange={(event) => setName(event.target.value)} />}
      </Field>
      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(() => online.join(code, name)); }}>
        <Field label="Room code" hint={hasName ? undefined : 'Enter your name first.'}>
          {(id) => (
            <div className="flex gap-2">
              <input id={id} className={`${inputClass} uppercase`} maxLength={5} autoComplete="off" autoCapitalize="characters" value={code} onChange={(event) => setCode(event.target.value)} />
              <Button type="submit" variant={goBackFirst ? 'plain' : 'primary'} className="shrink-0" disabled={busy || !hasName || code.trim().length < 5}>Join room</Button>
            </div>
          )}
        </Field>
      </form>
      <div className="flex flex-wrap gap-2 border-t border-line pt-5">
        <Button disabled={busy || !hasName} onClick={() => run(() => online.create(name))}>Create a new room</Button>
        <Button onClick={onBack}>Back</Button>
      </div>
    </div>
  );
}

function NameForm({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const next = value.trim();
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (next && next !== name) onSave(next); }}>
      <Field label="Your name">
        {(id) => (
          <div className="flex gap-2">
            <input id={id} className={inputClass} maxLength={20} autoComplete="nickname" value={value} onChange={(event) => setValue(event.target.value)} />
            <Button type="submit" className="shrink-0" disabled={!next || next === name}>Change name</Button>
          </div>
        )}
      </Field>
    </form>
  );
}

export function Lobby({ online, view, seat }: { online: OnlineGame; view: RoomView; seat: Seat }) {
  const [copied, setCopied] = useState(false);
  const isHost = view.hostId === seat.playerId;
  const mySeat = view.players.findIndex((player) => player.id === seat.playerId);
  const me = view.players[mySeat];
  const present = view.players.filter((player) => player.connected).length;
  const host = view.players.find((player) => player.id === view.hostId);
  const link = `${location.origin}${location.pathname}?room=${view.code}`;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Room code</h1>
        <p className="text-5xl font-bold tracking-wide tabular-nums">{view.code}</p>
        <Button
          className="mt-3"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              window.prompt('Copy this link', link);
            }
          }}
        >
          {copied ? 'Link copied' : 'Copy invite link'}
        </Button>
      </div>
      {!online.connected && <p role="status" className="rounded-md bg-accent px-3 py-2 font-semibold">Connection lost. Reconnecting.</p>}
      {online.error && <p role="alert" className="rounded-md border border-danger px-3 py-2 text-danger">{online.error}</p>}
      <section>
        <h2 className="mb-2 text-lg font-bold">Players ({view.players.length} of {MAX_PLAYERS})</h2>
        <ul className="divide-y divide-line border-y border-line">
          {view.players.map((player) => (
            <li key={player.id} className="flex items-center gap-3 py-2">
              {player.piece
                ? <PieceDisc piece={player.piece} color={cssColor(player.color)} className="size-10" />
                : <span className="size-10 shrink-0 rounded-full border-3 border-dashed" style={{ borderColor: cssColor(player.color) }} />}
              <span className="min-w-0 flex-1 truncate font-semibold">{player.name}{player.id === seat.playerId && ' (you)'}</span>
              <span className="text-muted">{!player.connected ? 'Offline' : player.id === view.hostId ? 'Host' : ''}</span>
            </li>
          ))}
        </ul>
      </section>
      {me && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">You</h2>
          <NameForm key={me.name} name={me.name} onSave={(name) => void online.changeName(name)} />
          <ColorPicker label="Your color" seat={mySeat} players={view.players} onPick={(color) => void online.chooseColor(color)} />
          <PiecePicker label="Your piece" seat={mySeat} players={view.players} onPick={(piece) => void online.choosePiece(piece)} />
          {!me.piece && <p className="text-sm text-muted">Anyone who does not pick a piece gets a free one.</p>}
        </section>
      )}
      <SettingsForm settings={view.settings} disabled={!isHost} onChange={(settings) => void online.changeSettings(settings)} />
      <OpeningMoney players={view.players.length} />
      <div className="flex flex-wrap items-center gap-2">
        {isHost && <Button variant="primary" disabled={present < MIN_PLAYERS} onClick={() => void online.start()}>Start the game</Button>}
        <Button onClick={() => void online.leave()}>Leave room</Button>
        <p className="text-muted">{!isHost ? `${host?.name} starts the game.` : present < MIN_PLAYERS ? 'Waiting for another player.' : ''}</p>
      </div>
    </div>
  );
}
