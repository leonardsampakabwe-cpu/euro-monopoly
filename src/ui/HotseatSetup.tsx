import { useState } from 'react';
import {
  assignColors, assignPieces, DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS, type Piece, type PlayerColor, type Settings,
} from '../engine';
import { OpeningMoney } from './OpeningMoney';
import { Button, Field, inputClass } from './parts';
import { ColorPicker, cssColor, PieceDisc, PiecePicker } from './pieces';
import { SettingsForm } from './SettingsForm';

export interface SetupPlayer {
  name: string;
  /** Null until it is picked. */
  piece: Piece | null;
  color: PlayerColor | null;
}
const newPlayer: SetupPlayer = { name: '', piece: null, color: null };

export function HotseatSetup({ onStart, onBack }: { onStart: (players: SetupPlayer[], settings: Settings) => void; onBack: () => void }) {
  const [players, setPlayers] = useState([newPlayer, newPlayer, newPlayer]);
  const [picking, setPicking] = useState<number | null>(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const finalPlayers = players.map((player, index) => ({ ...player, name: player.name.trim() || `Player ${index + 1}` }));
  const unique = new Set(finalPlayers.map(({ name }) => name.toLowerCase())).size === players.length;
  // What everyone gets if nobody picks anything else. Only what is really picked is taken.
  const pieces = assignPieces(players.map((player) => player.piece));
  const colors = assignColors(players.map((player) => player.color));
  const change = (index: number, part: Partial<SetupPlayer>) =>
    setPlayers(players.map((player, i) => (i === index ? { ...player, ...part } : player)));
  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); if (unique) onStart(finalPlayers, settings); }}>
      <h1 className="text-2xl font-bold">Play on this computer</h1>
      <div className="space-y-3">
        {players.map(({ name }, index) => (
          <div key={index} className="space-y-3">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label={`Player ${index + 1}`}>
                  {(id) => (
                    <input
                      id={id} className={inputClass} maxLength={20} autoComplete="off" placeholder={`Player ${index + 1}`} value={name}
                      onChange={(event) => change(index, { name: event.target.value })}
                    />
                  )}
                </Field>
              </div>
              <Button
                aria-expanded={picking === index} aria-label={`${picking === index ? 'Finish' : 'Change'} the piece and color of player ${index + 1}`}
                className="flex items-center gap-2 py-0.5 pl-1.5" onClick={() => setPicking(picking === index ? null : index)}
              >
                <PieceDisc piece={pieces[index]!} color={cssColor(colors[index]!)} />
                {picking === index ? 'Done' : 'Change'}
              </Button>
              {players.length > MIN_PLAYERS && (
                <Button
                  aria-label={`Remove player ${index + 1}`}
                  onClick={() => { setPlayers(players.filter((_, i) => i !== index)); setPicking(null); }}
                >
                  Remove
                </Button>
              )}
            </div>
            {picking === index && (
              <div className="space-y-2 rounded-md bg-board p-3">
                <ColorPicker
                  label={`Color for player ${index + 1}`} seat={index}
                  players={finalPlayers.map((player, i) => (i === index ? { ...player, color: colors[i]! } : player))}
                  onPick={(color) => change(index, { color })}
                />
                <PiecePicker
                  label={`Piece for player ${index + 1}`} seat={index}
                  players={finalPlayers.map((player, i) => ({ ...player, color: colors[i]!, piece: i === index ? pieces[i]! : player.piece }))}
                  onPick={(piece) => change(index, { piece })}
                />
              </div>
            )}
          </div>
        ))}
        {players.length < MAX_PLAYERS && <Button onClick={() => setPlayers([...players, newPlayer])}>Add a player</Button>}
        {!unique && <p className="text-sm text-danger">Give each player a different name.</p>}
      </div>
      <SettingsForm settings={settings} onChange={setSettings} />
      <OpeningMoney players={players.length} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!unique}>Start the game</Button>
        <Button onClick={onBack}>Back</Button>
      </div>
    </form>
  );
}
