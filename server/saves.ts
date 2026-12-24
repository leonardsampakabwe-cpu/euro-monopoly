import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { gameData } from '../src/data';
import type { GameState, Settings } from '../src/engine';

/** Raise this when the saved shape or GameState changes, so old files are skipped instead of breaking a game. */
const SAVE_VERSION = 1;

export interface SavedRoom {
  code: string;
  hostId: string;
  settings: Settings;
  members: { id: string; name: string; token: string }[];
  state: GameState;
  /** Time of the last move, in milliseconds. */
  savedAt: number;
}

export interface RoomStore {
  load: () => SavedRoom[];
  save: (room: SavedRoom) => void;
  remove: (code: string) => void;
}

/** The order of tiles and cards. A game cannot continue on a different board. */
const boardLayout = [gameData.board.tiles, gameData.cards.chance, gameData.cards.communityChest]
  .map((items) => items.map((item) => item.id).join())
  .join('|');

const fileSchema = z.object({
  version: z.literal(SAVE_VERSION),
  boardLayout: z.literal(boardLayout),
  room: z.object({
    code: z.string().regex(/^[A-Z2-9]{5}$/),
    hostId: z.string(),
    settings: z.looseObject({}),
    members: z.array(z.object({ id: z.string(), name: z.string(), token: z.string() })).min(1),
    state: z.looseObject({ players: z.array(z.unknown()).min(1), phase: z.looseObject({ type: z.string() }) }),
    savedAt: z.number(),
  }),
});

/**
 * Keeps one file per running game. The files hold the players' secret seat tokens and the card order,
 * so the folder must never be public. A disk problem is logged, but never stops a game.
 */
export function fileStore(folder: string): RoomStore {
  mkdirSync(folder, { recursive: true });
  const fileFor = (code: string) => join(folder, `${code}.json`);
  const tryDisk = (what: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      console.error(`Could not ${what}:`, error instanceof Error ? error.message : error);
    }
  };

  return {
    load() {
      const rooms: SavedRoom[] = [];
      for (const name of readdirSync(folder).filter((file) => file.endsWith('.json'))) {
        // A skipped file is left alone, so nothing is lost if it can be repaired.
        tryDisk(`load the saved game ${name}`, () => {
          const file = fileSchema.safeParse(JSON.parse(readFileSync(join(folder, name), 'utf8')));
          if (!file.success) throw new Error('the file is damaged, or from another version of the game or board');
          rooms.push(file.data.room as unknown as SavedRoom);
        });
      }
      return rooms;
    },
    save(room) {
      tryDisk(`save the game in room ${room.code}`, () => {
        // Write next to the old file and swap, so a crash halfway never leaves a broken save.
        const temporary = `${fileFor(room.code)}.tmp`;
        writeFileSync(temporary, JSON.stringify({ version: SAVE_VERSION, boardLayout, room }));
        renameSync(temporary, fileFor(room.code));
      });
    },
    remove(code) {
      tryDisk(`delete the saved game in room ${code}`, () => { rmSync(fileFor(code), { force: true }); });
    },
  };
}
