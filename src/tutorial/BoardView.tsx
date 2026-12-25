import { useMemo } from 'react';
import { Board } from '../ui/Board';
import { cellOf, INNER_EDGE, middle, sideOf } from '../ui/boardLayout';
import { Dice } from '../ui/Dice';
import { tileCenter } from '../ui/pieces3d/view';
import type { Session } from '../ui/session';
import { useDiceRoll } from '../ui/useDiceRoll';
import type { Shot } from './show';
import { useDirector, useView } from './useShow';

export interface Box { x: number; y: number; w: number; h: number }

/** The size the board is drawn at. Large, so that it stays sharp when the camera comes close. */
const boardSize = (box: Box) => Math.max(Math.min(box.w, box.h), 1350 / Math.min(2, window.devicePixelRatio || 1));

function cameraTo({ at, zoom, tilt = 0 }: Shot, box: Box, size: number): string {
  const centers = at?.map(tileCenter) ?? [[50, 50] as const];
  const average = (axis: 0 | 1) => centers.reduce((sum, center) => sum + center[axis], 0) / centers.length / 100;
  const scale = (Math.min(box.w, box.h) * zoom) / size;
  const wide = size * scale;
  // Close to an edge the picture shows more of the board, not of the empty table.
  const along = (start: number, length: number, center: number) => {
    const wanted = start + length / 2 - center * wide;
    const spare = length * 0.06;
    return wide < length ? wanted : Math.min(start + spare, Math.max(start + length - spare - wide, wanted));
  };
  const [x, y] = [along(box.x, box.w, average(0)), along(box.y, box.h, average(1))];
  return `translate(${x}px, ${y}px) scale(${scale}) rotate(${tilt}deg)`;
}

function TapRing({ index }: { index: number }) {
  const { row, column } = cellOf(index);
  const side = sideOf(index);
  const upright = side === 'bottom' || side === 'top';
  const [narrow, deep] = [(100 - INNER_EDGE * 2) / 9, INNER_EDGE];
  const [w, h] = index % 10 === 0 ? [deep, deep] : upright ? [narrow, deep] : [deep, narrow];
  return <span className="tour-ring" style={{ left: `${middle(column) - w / 2}%`, top: `${middle(row) - h / 2}%`, width: `${w}%`, height: `${h}%` }} />;
}

function JailBars() {
  return (
    <svg
      viewBox="0 0 100 130" aria-hidden preserveAspectRatio="none" className="tour-bars pointer-events-none absolute z-30"
      style={{ left: '-0.6%', bottom: '-0.6%', width: `${INNER_EDGE + 1.2}%`, height: `${INNER_EDGE * 1.35}%` }}
    >
      {[8, 29, 50, 71, 92].map((x) => (
        <g key={x}>
          <rect x={x - 4.5} y="4" width="9" height="122" rx="4" fill="#39434a" />
          <rect x={x - 2.6} y="4" width="2.4" height="122" fill="#a9b6bf" />
        </g>
      ))}
      {[14, 108].map((y) => <rect key={y} x="0" y={y} width="100" height="10" rx="4" fill="#525e66" />)}
    </svg>
  );
}

const nothing = () => {};

/** The real board of the game, seen through a camera. */
export function BoardView({ box }: { box: Box }) {
  const show = useDirector();
  const game = useView((view) => view.game);
  const shot = useView((view) => view.shot);
  const jailBars = useView((view) => view.jailBars);
  const tap = useView((view) => view.ask?.tap ?? null);
  const live = useMemo<Session>(() => ({
    game, send: async () => false, meId: null, error: null, clearError: nothing, leave: nothing, offlineIds: new Set(), reconnecting: false,
    roomCode: null, clockOffset: 0, playAgain: null, removePlayer: null,
  }), [game]);
  const { session, dice } = useDiceRoll(live);
  const size = boardSize(box);
  return (
    <div className="tour-camera" style={{ width: size, height: size, transform: cameraTo(shot, box, size) }}>
      <Board
        game={session.game} rolling={dice?.rolling ?? false}
        onOpen={(tileId) => show.tapTile(game.data.board.tiles.findIndex((tile) => tile.id === tileId))}
      >
        <div className="grid size-full place-items-center">
          {dice ? <Dice {...dice} /> : <p className="-rotate-12 text-center font-condensed text-[11cqw] leading-[0.9] font-semibold text-line">Euro<br />Monopoly</p>}
        </div>
      </Board>
      {jailBars && <JailBars />}
      {tap !== null && <TapRing index={tap} />}
    </div>
  );
}
