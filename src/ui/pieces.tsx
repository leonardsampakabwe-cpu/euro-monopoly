import { useEffect, useSyncExternalStore } from 'react';
import { PIECES, PLAYER_COLORS, type Piece, type PlayerColor } from '../engine';
import { imageOf, onImageDrawn, requestImage } from './pieces3d/images';

const names: Record<Piece, string> = {
  ship: 'Ship', penguin: 'Penguin', horse: 'Rider', car: 'Car', sleigh: 'Sleigh', rocket: 'Rocket', balloon: 'Balloon', dinosaur: 'T. rex',
};

export const cssColor = (color: PlayerColor) => `var(--color-player-${color})`;

/** The first letters stand in when the browser cannot draw 3D. */
function PieceImage({ piece, color, className = '' }: { piece: Piece; color: string; className?: string }) {
  const image = useSyncExternalStore(onImageDrawn, () => imageOf(piece, color));
  useEffect(() => requestImage(piece, color), [piece, color]);
  if (image) return <img src={image} alt="" draggable={false} className={`object-contain ${className}`} />;
  if (image === undefined) return <span className={className} />;
  return <span className="text-xs font-bold text-ink">{piece.slice(0, 2).toUpperCase()}</span>;
}

/** A piece on a disc with a rim in the player's color. */
export function PieceDisc({ piece, color, className = 'size-9' }: { piece: Piece; color: string; className?: string }) {
  return (
    <span
      aria-hidden className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-full border-2 ${className}`}
      style={{ borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 18%, white)` }}
    >
      <PieceImage piece={piece} color={color} className="size-full" />
    </span>
  );
}

/** Who else has picked this option, or null when it is free or your own. */
function takenBy<T>(options: { name: string; picked: T | null }[], seat: number, option: T): string | null {
  const owner = options.findIndex(({ picked }) => picked === option);
  return owner === -1 || owner === seat ? null : `Taken by ${options[owner]!.name}`;
}

const pickState = (mine: boolean) => (mine ? 'border-transparent ring-3 ring-accent-deep' : 'border-line');

/** All pieces in a grid. Pieces of other players show in their color and cannot be picked. */
export function PiecePicker({ label, seat, players, onPick }: {
  label: string; seat: number; players: { name: string; piece: Piece | null; color: PlayerColor }[]; onPick: (piece: Piece) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-4 gap-2">
      {PIECES.map((piece) => {
        const by = takenBy(players.map(({ name, piece: picked }) => ({ name, picked })), seat, piece);
        const mine = players[seat]?.piece === piece;
        const { color } = (by && players.find((player) => player.piece === piece)) || players[seat]!;
        return (
          <button
            key={piece} type="button" title={by ?? undefined} aria-label={by ? `${names[piece]}. ${by}` : names[piece]} aria-pressed={mine}
            disabled={by !== null}
            className={`flex min-w-0 flex-col items-center rounded-md border bg-white px-1 pt-2 pb-1 transition-colors disabled:cursor-not-allowed ${
              pickState(mine)} ${by ? 'opacity-45' : 'hover:border-muted hover:bg-board'}`}
            onClick={() => onPick(piece)}
          >
            <PieceImage piece={piece} color={cssColor(color)} className="aspect-square w-full max-w-20" />
            <span className="text-sm font-medium">{names[piece]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** All player colors. Colors of other players cannot be picked. */
export function ColorPicker({ label, seat, players, onPick }: {
  label: string; seat: number; players: { name: string; color: PlayerColor | null }[]; onPick: (color: PlayerColor) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-4 gap-2">
      {PLAYER_COLORS.map((color) => {
        const by = takenBy(players.map(({ name, color: picked }) => ({ name, picked })), seat, color);
        return (
          <button
            key={color} type="button" title={by ?? undefined} aria-label={by ? `${color}. ${by}` : color} aria-pressed={players[seat]?.color === color}
            disabled={by !== null}
            className={`min-h-10 rounded-md border text-sm font-semibold text-white capitalize pointer-coarse:min-h-11 disabled:cursor-not-allowed ${
              pickState(players[seat]?.color === color)} ${by ? 'opacity-35' : ''}`}
            style={{ backgroundColor: cssColor(color) }} onClick={() => onPick(color)}
          >
            {color}
          </button>
        );
      })}
    </div>
  );
}
