import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Tile } from '../data/schema';
import {
  activePlayers, holdingOf, HOTEL_LEVEL, isPledged, isProperty, playerById, rentFor, type Game, type Player,
} from '../engine';
import { cellOf, middle, sideOf, TRACKS, type Side } from './boardLayout';
import { euro, levelName } from './format';
import { useAnimationsOn } from './motion';
import { playerColor, PlayerDot } from './parts';
import { PieceDisc } from './pieces';
import { plainColor } from './pieces3d/images';
import { MARGIN, Stage } from './pieces3d/stage';
import { stopover } from './stopover';

const layout: Record<Side, { tile: string; bar: string; owner: string }> = {
  bottom: { tile: 'flex-col', bar: 'h-[22%] w-full border-b', owner: 'inset-x-0 bottom-0 h-[7%]' },
  left: { tile: 'flex-row-reverse', bar: 'h-full w-[22%] flex-col border-l', owner: 'inset-y-0 left-0 w-[7%]' },
  top: { tile: 'flex-col-reverse', bar: 'h-[22%] w-full border-t', owner: 'inset-x-0 top-0 h-[7%]' },
  right: { tile: 'flex-row', bar: 'h-full w-[22%] flex-col border-r', owner: 'inset-y-0 right-0 w-[7%]' },
};

/** Stands in for the 3D buildings when the browser cannot draw them. */
function FlatBuildings({ level }: { level: number }) {
  if (level === HOTEL_LEVEL) {
    return (
      <svg viewBox="0 0 20 20" aria-hidden className="size-[2.8cqw] shrink-0">
        <path d="M2 19V8l8-7 8 7v11z" className="fill-danger stroke-white" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M5.5 9H9v3H5.5zM11 9h3.5v3H11zM5.5 14H9v3H5.5zM11 14h3.5v3H11z" className="fill-white" />
      </svg>
    );
  }
  return Array.from({ length: level }, (_, index) => (
    <svg key={index} viewBox="0 0 20 20" aria-hidden className="size-[1.9cqw] shrink-0">
      <path d="M1 10l9-9 9 9h-2.5v9h-13v-9z" className="fill-gain stroke-white" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8 12h4v7H8z" className="fill-white" />
    </svg>
  ));
}

function describe(game: Game, tile: Tile): string {
  if (!isProperty(tile)) return tile.type === 'tax' ? `${tile.name}, pay ${euro(tile.amount)}` : tile.name;
  const { ownerId, level } = holdingOf(game.state, tile.id);
  const owner = game.state.players.find((player) => player.id === ownerId);
  if (!owner) return `${tile.name}, for sale at ${euro(tile.price)}`;
  return `${tile.name}, owned by ${owner.name}${tile.type === 'street' ? `, ${levelName(level).toLowerCase()}` : ''}`;
}

/** On the top side flags and buildings stand below the names, so those keep some distance. Stations have no color bar and need more. */
function roomAround(tile: Tile, index: number): string {
  if (sideOf(index) !== 'top' || !isProperty(tile)) return 'p-[0.35cqw]';
  return `px-[0.35cqw] pt-[1cqw] ${tile.type === 'street' ? 'pb-[2.6cqw]' : 'pb-[4.7cqw]'}`;
}

function TileButton({ game, tile, index, highlighted, flat, onOpen, onPeek }: {
  game: Game; tile: Tile; index: number; highlighted: boolean; flat: boolean;
  onOpen: (tileId: string) => void; onPeek: (index: number | null) => void;
}) {
  const { row, column } = cellOf(index);
  const side = layout[sideOf(index)];
  const isCorner = index % 10 === 0;
  const holding = isProperty(tile) ? holdingOf(game.state, tile.id) : null;
  const owner = holding?.ownerId ? playerById(game.state, holding.ownerId) : null;
  const price = tile.type === 'tax' ? tile.amount : isProperty(tile) && !owner ? tile.price : null;
  const className = `relative flex min-w-0 overflow-hidden border-[0.5px] border-muted/50 text-ink ${
    owner ? 'bg-[color-mix(in_srgb,var(--owner)_30%,var(--color-board))]' : 'bg-board'} ${isCorner ? '' : side.tile} ${
    highlighted ? 'z-10 outline-[0.4cqw] -outline-offset-[0.4cqw] outline-accent-deep' : ''}`;
  const style = { gridRow: row, gridColumn: column, '--owner': owner && playerColor(game.state, owner.id) } as CSSProperties;

  const content = (
    <>
      {tile.type === 'street' && (
        <span
          className={`flex shrink-0 items-center justify-center gap-[0.15cqw] border-muted/50 ${side.bar}`}
          style={{ backgroundColor: game.data.board.groupColors[tile.group] }}
        >
          {flat && <FlatBuildings level={holding!.level} />}
        </span>
      )}
      {/* On a phone only the owner fits. */}
      <span className={`min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-[0.2cqw] text-center font-condensed leading-[1.05] font-semibold ${
        owner ? 'flex' : 'hidden @min-[34rem]:flex'} ${isCorner ? 'text-[2cqw]' : 'text-[1.65cqw]'} ${roomAround(tile, index)}`}>
        <span className="hidden max-w-full @min-[34rem]:block">{tile.name}</span>
        {price !== null && <span className="text-[1.5cqw] font-medium text-muted tabular-nums">{euro(price)}</span>}
        {/* Flat pieces are discs as well. A disc here would look like a piece on this tile, so they get the name. */}
        {owner && (flat
          ? <span className="hidden max-w-full truncate text-[1.5cqw] font-medium @min-[34rem]:block">{owner.name}</span>
          : <PlayerDot state={game.state} playerId={owner.id} className="size-[4.6cqw] @min-[34rem]:size-[3.3cqw]" />)}
      </span>
      {isCorner && (
        <span className="m-auto px-0.5 text-center font-condensed text-[10px] leading-none font-semibold @min-[34rem]:hidden">
          {tile.name.split(' / ')[0]}
        </span>
      )}
      {owner && <span className={`absolute bg-(--owner) ${side.owner}`} />}
    </>
  );
  if (!isProperty(tile)) return <div className={className} style={style}>{content}</div>;
  return (
    <button
      type="button" style={style} aria-label={describe(game, tile)}
      className={`${className} focus-visible:z-20 ${owner ? 'hover:bg-[color-mix(in_srgb,var(--owner)_12%,white)]' : 'hover:bg-white'}`}
      onClick={() => onOpen(tile.id)}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') onPeek(index); }}
      onPointerLeave={() => onPeek(null)} onFocus={() => onPeek(index)} onBlur={() => onPeek(null)}
    >
      {content}
    </button>
  );
}

/** Small card shown while pointing at a property. */
function Peek({ game, index }: { game: Game; index: number }) {
  const tile = game.data.board.tiles[index]!;
  if (!isProperty(tile)) return null;
  const { row, column } = cellOf(index);
  const { ownerId, level } = holdingOf(game.state, tile.id);
  const owner = game.state.players.find((player) => player.id === ownerId);
  const x = Math.min(82, Math.max(18, middle(column)));
  const style: CSSProperties = { left: `${x}%`, transform: 'translateX(-50%)' };
  if (row === 1) style.top = '14.5%';
  else if (row === 11) style.bottom = '14.5%';
  else {
    style.top = `${Math.min(70, Math.max(15, middle(row) - 6))}%`;
    style.left = column === 1 ? '14.5%' : undefined;
    style.right = column === 11 ? '14.5%' : undefined;
    style.transform = undefined;
  }
  const rent = tile.type === 'utility' ? null : rentFor(game, tile, 0);
  return (
    <div role="presentation" style={style} className="pointer-events-none absolute z-30 w-44 rounded-lg border border-line bg-white p-3 text-sm shadow-lg">
      <p className="font-bold">{tile.name}</p>
      {tile.type === 'street' && tile.street && <p className="text-muted">{tile.street}</p>}
      {owner ? (
        <>
          <p className="flex items-center gap-1.5"><PlayerDot state={game.state} playerId={owner.id} className="size-7" />{owner.name}</p>
          {tile.type === 'street' && <p className="text-muted">{levelName(level)}</p>}
          <p>{rent === null ? 'Rent depends on the dice' : `Rent ${euro(rent)}`}</p>
          {isPledged(game.state, tile.id) && <p className="text-danger">Guarantee for a loan</p>}
        </>
      ) : <p>For sale at {euro(tile.price)}</p>}
    </div>
  );
}

/** Stands in for the 3D pieces when the browser cannot draw them. */
function FlatPiece({ player, color, slot, together }: { player: Player; color: string; slot: number; together: number }) {
  const { row, column } = cellOf(player.position);
  const dx = together === 1 ? 0 : ((slot % 3) - 1) * 2.4;
  const dy = together === 1 ? 2 : (Math.floor(slot / 3) - 1) * 2.4;
  return (
    <span
      className="pointer-events-none absolute z-20 -translate-1/2"
      style={{ left: `${middle(column) + dx}%`, top: `${middle(row) + dy}%` }}
    >
      <PieceDisc piece={player.piece} color={color} className="size-6 shadow-md" />
    </span>
  );
}

/** The 3D view over the board, with all pieces, flags and buildings. */
function Scene({ game, flat, onFlat }: { game: Game; flat: boolean; onFlat: () => void }) {
  const { state, data } = game;
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const shown = useRef(state);
  const animations = useAnimationsOn();
  const players = activePlayers(state);
  const pieces = players.map((player) => {
    const sharing = players.filter((other) => other.position === player.position);
    return { player, color: playerColor(state, player.id), slot: sharing.indexOf(player), together: sharing.length };
  });

  useEffect(() => {
    try {
      stage.current = new Stage(host.current!);
    } catch {
      onFlat();
    }
    return () => {
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);
  useEffect(() => {
    const stop = stopover(game, shown.current);
    shown.current = state;
    const owned = data.board.tiles.flatMap((tile, index) => {
      if (!isProperty(tile)) return [];
      const { ownerId, level } = holdingOf(state, tile.id);
      return ownerId ? [{ tile: index, level, color: plainColor(playerColor(state, ownerId)) }] : [];
    });
    stage.current?.update(pieces.map(({ player, color, slot, together }) => ({
      id: player.id, piece: player.piece, color: plainColor(color), tile: player.position, inJail: player.inJail,
      stopover: stop?.playerId === player.id ? stop.tile : null, isCurrent: player.id === state.currentPlayerId, slot, together,
    })), owned, animations);
  });

  return (
    <>
      <div ref={host} aria-hidden className="pointer-events-none absolute z-20" style={{ inset: `-${MARGIN}%` }} />
      {flat && pieces.map(({ player, ...rest }) => <FlatPiece key={player.id} player={player} {...rest} />)}
    </>
  );
}

export function Board({ game, rolling, onOpen, children }: {
  game: Game; rolling: boolean; onOpen: (tileId: string) => void; children: ReactNode;
}) {
  const [peek, setPeek] = useState<number | null>(null);
  /** The browser cannot draw in 3D. */
  const [flat, setFlat] = useState(false);
  const { state, data } = game;
  const current = activePlayers(state).find((player) => player.id === state.currentPlayerId);
  const { phase } = state;
  // The Bank can auction any property, so show which one it is.
  const offered = phase.type === 'auctionInvite' || (phase.type === 'auction' && phase.byBank) ? phase.tileId : null;
  return (
    <div className="@container relative aspect-square w-full rounded-lg bg-board shadow-xl">
      <div className="grid size-full overflow-hidden rounded-lg" style={{ gridTemplateColumns: TRACKS, gridTemplateRows: TRACKS }}>
        {data.board.tiles.map((tile, index) => (
          <TileButton
            key={tile.id} game={game} tile={tile} index={index} highlighted={offered ? tile.id === offered : current?.position === index} flat={flat}
            onOpen={onOpen} onPeek={setPeek}
          />
        ))}
        {/* While the dice roll they may cross the tiles. */}
        <div className={`col-start-2 col-end-11 row-start-2 row-end-11 min-h-0 min-w-0 border-[0.5px] border-muted/50 ${rolling ? 'relative z-20' : 'overflow-hidden'}`}>
          {children}
        </div>
      </div>
      <Scene game={game} flat={flat} onFlat={() => setFlat(true)} />
      {peek !== null && <Peek game={game} index={peek} />}
    </div>
  );
}
