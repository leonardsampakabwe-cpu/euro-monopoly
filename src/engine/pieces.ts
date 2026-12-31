import { RuleError, type GameState } from './types';

/** The pieces players can move around the board: one for each of the most players. */
export const PIECES = ['ship', 'penguin', 'horse', 'car', 'sleigh', 'rocket', 'balloon', 'dinosaur'] as const;
export type Piece = (typeof PIECES)[number];

/** The colors of the players, in the order they are given out. index.css says what each one looks like. */
export const PLAYER_COLORS = ['red', 'blue', 'green', 'orange', 'purple', 'teal', 'pink', 'brown'] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];

type Choice<T> = T | null | undefined;

/** Keeps everything that was chosen. Players who did not choose get the usual one for their seat, or a free one if that is taken. */
function assign<T extends string>(all: readonly T[], chosen: readonly Choice<T>[], what: string): T[] {
  const taken = chosen.filter((choice) => choice != null);
  if (new Set(taken).size !== taken.length) throw new RuleError(`Two players have the same ${what}.`);
  const seated = chosen.map((choice, seat) => choice ?? all.find((option, index) => index === seat && !taken.includes(option)));
  const free = all.filter((option) => !seated.includes(option));
  return seated.map((option) => option ?? free.shift()!);
}

export const assignPieces = (chosen: readonly Choice<Piece>[]) => assign(PIECES, chosen, 'piece');
export const assignColors = (chosen: readonly Choice<PlayerColor>[]) => assign(PLAYER_COLORS, chosen, 'color');

/** Pieces of an older version, and the one that took their place. The others are gone, so those players get a free piece. */
const renamed: Record<string, Piece> = { sailboat: 'ship', dog: 'penguin' };
function currentPiece(piece: string | undefined): Piece | undefined {
  return PIECES.find((known) => known === piece) ?? renamed[piece ?? ''];
}

/** The history of an older version, which only had what moved the share price. */
interface MarketNews {
  turnNumber: number;
  headline: string;
  priceBefore: number;
  priceAfter: number;
}

/** Fills in what games saved by an older version do not have yet. */
export function upgradeState(saved: GameState): GameState {
  const { marketNews = [], ...state } = saved as GameState & { marketNews?: MarketNews[] };
  const pieces = assignPieces(state.players.map((player) => currentPiece(player.piece)));
  const colors = assignColors(state.players.map((player) => player.color));
  const { phase } = state;
  return {
    ...state,
    // Before the Bank held auctions, each one started at €1.
    phase: phase.type === 'auction' ? { ...phase, startPrice: phase.startPrice ?? 1, byBank: phase.byBank ?? false } : phase,
    rollCount: state.rollCount ?? 0,
    rolls: state.rolls ?? [],
    log: state.log ?? marketNews.map(({ turnNumber, headline, priceBefore, priceAfter }, index) => ({
      // Below 0, so these never clash with new lines.
      id: index - marketNews.length,
      round: Math.min(state.round, Math.ceil(turnNumber / state.players.length)),
      playerId: state.players.find(({ name }) => headline.startsWith(`${name} `))?.id ?? null,
      text: headline,
      priceChange: priceAfter - priceBefore,
    })),
    players: state.players.map((player, index) => ({ ...player, piece: pieces[index]!, color: colors[index]! })),
  };
}
