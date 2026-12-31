import { z } from 'zod';
import { PIECES, PLAYER_COLORS, type Action, type GameState, type Piece, type PlayerColor, type Settings } from '../engine';

// Everything a browser sends is checked against these shapes before the engine sees it.

const id = z.string().min(1).max(40);
const amount = z.int().nonnegative();
const tradeSide = z.strictObject({ cash: amount, tileIds: z.array(id).max(40), jailCards: z.int().min(0).max(40) });

const plain = <T extends string>(type: T) => z.strictObject({ type: z.literal(type) });

export const moveSchema = z.discriminatedUnion('type', [
  plain('rollDice'),
  plain('payJailFine'),
  plain('useJailCard'),
  plain('endTurn'),
  plain('buyProperty'),
  plain('declineProperty'),
  plain('passBid'),
  plain('joinAuction'),
  plain('skipAuction'),
  plain('payDebt'),
  plain('declareBankruptcy'),
  z.strictObject({ type: z.literal('bid'), amount }),
  z.strictObject({ type: z.literal('build'), tileId: id, levels: amount }),
  z.strictObject({ type: z.literal('sellBuildings'), tileId: id, levels: amount }),
  z.strictObject({ type: z.literal('sellDeed'), tileId: id }),
  z.strictObject({ type: z.literal('buyShares'), amount }),
  z.strictObject({ type: z.literal('sellShares'), shares: z.union([z.number().positive(), z.literal('all')]) }),
  z.strictObject({ type: z.literal('borrow'), amount }),
  z.strictObject({ type: z.literal('repayBank'), amount }),
  z.strictObject({ type: z.literal('repayPlayer'), loanId: id, amount }),
  z.strictObject({ type: z.literal('offerLoan'), lenderId: id, borrowerId: id, amount, collateralTileId: id.nullable() }),
  z.strictObject({ type: z.literal('offerTrade'), toId: id, give: tradeSide, get: tradeSide }),
  z.strictObject({ type: z.literal('acceptOffer'), offerId: id }),
  z.strictObject({ type: z.literal('cancelOffer'), offerId: id }),
]);

// The build fails here if the engine and this list of moves ever differ.
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type EngineMove = Without<Action, 'playerId'>;
type SameMoves = [z.infer<typeof moveSchema>['type'], EngineMove['type']] extends [EngineMove['type'], z.infer<typeof moveSchema>['type']] ? true : never;
export const sameMoves: SameMoves = true;

export const settingsSchema: z.ZodType<Settings> = z.strictObject({
  endTrigger: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('turnLimit'), rounds: z.int().min(1).max(1000) }),
    z.strictObject({ type: z.literal('timeLimitMinutes'), minutes: z.int().min(1).max(1000) }),
    plain('firstBankruptcy'),
    plain('lastPlayerStanding'),
  ]),
  bankBuybackRate: z.number().min(0).max(0.5),
  allowBuildOnPurchaseTurn: z.boolean(),
  allowClassicMortgage: z.literal(false),
});

export const nameSchema = z.string().trim().min(1, 'Enter your name.').max(20, 'Use a name of at most 20 letters.');
export const codeSchema = z.string().trim().toUpperCase().max(10);
export const playerIdSchema = id;
export const pieceSchema = z.enum(PIECES);
export const colorSchema = z.enum(PLAYER_COLORS);
export const resumeSchema = z.strictObject({ code: codeSchema, token: z.string().max(100) });

/** What every player in a room sees. The dice seed and card order are left out. */
export interface RoomView {
  code: string;
  hostId: string;
  players: { id: string; name: string; piece: Piece | null; color: PlayerColor; connected: boolean }[];
  settings: Settings;
  state: GameState | null;
  /** The server's clock when it sent this, in milliseconds. The clock of a player's computer can be off. */
  now: number;
}

/** Proves which seat a browser has. The token is secret to that player. */
export interface Seat {
  code: string;
  playerId: string;
  token: string;
}

export type Reply<T = null> = { ok: true; value: T } | { ok: false; error: string };
type Ack<T = null> = (reply: Reply<T>) => void;

export interface ClientEvents {
  createRoom: (name: string, ack: Ack<Seat>) => void;
  joinRoom: (request: { code: string; name: string }, ack: Ack<Seat>) => void;
  resume: (request: { code: string; token: string }, ack: Ack<Seat>) => void;
  leaveRoom: (ack: Ack) => void;
  changeName: (name: string, ack: Ack) => void;
  choosePiece: (piece: Piece, ack: Ack) => void;
  chooseColor: (color: PlayerColor, ack: Ack) => void;
  changeSettings: (settings: Settings, ack: Ack) => void;
  startGame: (ack: Ack) => void;
  backToLobby: (ack: Ack) => void;
  /** Host only, and only for a player who is offline. */
  removePlayer: (playerId: string, ack: Ack) => void;
  move: (move: EngineMove, ack: Ack) => void;
}

export interface ServerEvents {
  room: (view: RoomView) => void;
}
