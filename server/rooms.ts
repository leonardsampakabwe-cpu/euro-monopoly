import { randomBytes, randomInt } from 'node:crypto';
import { gameData } from '../src/data';
import {
  applyAction, createGame, DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, RuleError, upgradeState, withoutPlayer,
  type Action, type Game, type Piece, type PlayerColor, type Settings,
} from '../src/engine';
import type { RoomView, Seat } from '../src/online/protocol';
import type { RoomStore } from './saves';

/** No letters or digits that look alike. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const MAX_ROOMS = 1000;
/** How long an auction of the Bank waits for the answer of someone who lost their connection. */
const ANSWER_TIME = 20 * 1000;
const EMPTY_ROOM_LIFETIME = 12 * 60 * 60 * 1000;

interface Member {
  id: string;
  name: string;
  token: string;
  /** Null until the player picks one. */
  piece: Piece | null;
  color: PlayerColor;
  /** Open browser tabs for this seat. */
  connections: number;
  /** When the last tab closed. Only counts while there are none. */
  offlineSince: number;
}

interface Room {
  code: string;
  hostId: string;
  members: Member[];
  settings: Settings;
  game: Game | null;
  lastUsed: number;
}

const newSeed = () => randomInt(2 ** 32) | 0;

/**
 * All rooms, kept in memory. With a store, running games are also saved after every change and
 * loaded again on start. Knows nothing about sockets, so it can be tested alone.
 */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  private readonly now: () => number;
  private readonly store: RoomStore | null;

  constructor({ now = Date.now, store = null }: { now?: () => number; store?: RoomStore | null } = {}) {
    this.now = now;
    this.store = store;
    for (const { code, hostId, settings, members, state, savedAt } of store?.load() ?? []) {
      // The time the server was off does not count towards a time limit.
      const startedAt = state.startedAt + Math.max(0, now() - savedAt);
      const game = { data: gameData, state: { ...upgradeState(state), startedAt } };
      this.rooms.set(code, {
        code, hostId, settings, game, lastUsed: now(),
        members: withLooks(members.map((member) => ({ ...member, piece: null, color: PLAYER_COLORS[0], connections: 0, offlineSince: now() })), game),
      });
    }
  }

  get count(): number {
    return this.rooms.size;
  }

  create(name: string): Seat {
    this.removeOldRooms();
    if (this.rooms.size >= MAX_ROOMS) throw new RuleError('The server is full. Try again later.');
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    } while (this.rooms.has(code));
    const member = newMember(name, [], this.now());
    this.rooms.set(code, {
      code, hostId: member.id, members: [member], settings: DEFAULT_SETTINGS, game: null, lastUsed: this.now(),
    });
    return { code, playerId: member.id, token: member.token };
  }

  join(code: string, name: string): Seat {
    const room = this.find(code);
    if (room.game) throw new RuleError('That game has already started.');
    if (room.members.length >= MAX_PLAYERS) throw new RuleError('That room is full.');
    requireFreeName(room.members, name);
    const member = newMember(name, room.members, this.now());
    room.members.push(member);
    return { code, playerId: member.id, token: member.token };
  }

  resume(code: string, token: string): Seat {
    const member = this.find(code).members.find((candidate) => candidate.token === token);
    if (!member) throw new RuleError('Your seat in that room is gone.');
    return { code, playerId: member.id, token };
  }

  /** Counts a tab opening (+1) or closing (-1). */
  connection(code: string, playerId: string, change: 1 | -1): void {
    const room = this.rooms.get(code);
    const member = room?.members.find((candidate) => candidate.id === playerId);
    if (!room || !member) return;
    member.connections += change;
    room.lastUsed = this.now();
    if (member.connections === 0) member.offlineSince = this.now();
  }

  /** Leaving a lobby gives up the seat. Leaving a running game keeps it, so the player can come back. */
  leave(code: string, playerId: string): void {
    const room = this.find(code);
    if (room.game) return;
    room.members = room.members.filter((member) => member.id !== playerId);
    if (room.members.length === 0) this.rooms.delete(code);
    else if (room.hostId === playerId) room.hostId = (room.members.find((m) => m.connections > 0) ?? room.members[0]!).id;
  }

  changeName(code: string, playerId: string, name: string): void {
    this.changeMember(code, playerId, (others) => {
      requireFreeName(others, name);
      return { name };
    });
  }

  choosePiece(code: string, playerId: string, piece: Piece): void {
    this.changeMember(code, playerId, (others) => {
      const owner = others.find((member) => member.piece === piece);
      if (owner) throw new RuleError(`${owner.name} already has that piece.`);
      return { piece };
    });
  }

  chooseColor(code: string, playerId: string, color: PlayerColor): void {
    this.changeMember(code, playerId, (others) => {
      const owner = others.find((member) => member.color === color);
      if (owner) throw new RuleError(`${owner.name} already has that color.`);
      return { color };
    });
  }

  changeSettings(code: string, playerId: string, settings: Settings): void {
    const room = this.findAsHost(code, playerId);
    requireLobby(room);
    room.settings = settings;
  }

  start(code: string, playerId: string): void {
    const room = this.findAsHost(code, playerId);
    requireLobby(room);
    const present = room.members.filter((member) => member.connections > 0);
    if (present.length < MIN_PLAYERS) throw new RuleError(`You need at least ${MIN_PLAYERS} players.`);
    room.game = createGame(gameData, { players: present, settings: room.settings, seed: newSeed(), now: this.now() });
    room.members = withLooks(present, room.game);
    this.save(room);
  }

  backToLobby(code: string, playerId: string): void {
    const room = this.findAsHost(code, playerId);
    if (room.game?.state.phase.type !== 'gameOver') throw new RuleError('The game is not over yet.');
    room.game = null;
    this.store?.remove(code);
  }

  /** Lets the game go on without someone who left. Their seat is gone, so they cannot come back into this game. */
  removePlayer(code: string, playerId: string, targetId: string): void {
    const room = this.findAsHost(code, playerId);
    if (!room.game) throw new RuleError('The game has not started yet.');
    const target = room.members.find((member) => member.id === targetId);
    if (!target) throw new RuleError('That player is not in this room.');
    if (target.connections > 0) throw new RuleError(`${target.name} is connected, so you cannot remove them.`);
    room.game = withoutPlayer(room.game, targetId, this.now());
    room.members = room.members.filter((member) => member !== target);
    if (room.hostId === targetId) room.hostId = playerId;
    room.lastUsed = this.now();
    this.save(room);
  }

  move(code: string, action: Action): void {
    const room = this.find(code);
    if (!room.game) throw new RuleError('The game has not started yet.');
    // Fresh randomness for every move, so nobody can work out the next roll from earlier ones.
    const { data, state } = room.game;
    room.game = applyAction({ data, state: { ...state, randomSeed: newSeed() } }, action, this.now());
    room.lastUsed = this.now();
    this.save(room);
  }

  /**
   * An auction of the Bank asks everyone. Whoever stays offline while the others have answered skips it, so
   * nobody has to wait for them. Returns the rooms where that happened. Rooms where everyone is gone just wait.
   */
  skipAbsent(): string[] {
    const changed: string[] = [];
    for (const { code, members, game } of this.rooms.values()) {
      const phase = game?.state.phase;
      if (phase?.type !== 'auctionInvite' || members.every((member) => member.connections === 0)) continue;
      const waiting = members.filter((member) => phase.waiting.includes(member.id));
      if (!waiting.every(({ connections, offlineSince }) => connections === 0 && this.now() - offlineSince >= ANSWER_TIME)) continue;
      for (const { id } of waiting) {
        // The invite can be over before the last one.
        if (this.rooms.get(code)!.game!.state.phase.type === 'auctionInvite') this.move(code, { type: 'skipAuction', playerId: id });
      }
      changed.push(code);
    }
    return changed;
  }

  view(code: string): RoomView {
    const room = this.find(code);
    const { members, settings, game } = room;
    return {
      code, hostId: actingHost(room), settings, now: this.now(),
      players: members.map(({ id, name, piece, color, connections }) => ({ id, name, piece, color, connected: connections > 0 })),
      state: game && { ...game.state, randomSeed: 0, decks: { chance: [], communityChest: [] } },
    };
  }

  removeOldRooms(): void {
    for (const room of this.rooms.values()) {
      const empty = room.members.every((member) => member.connections === 0);
      if (!empty || this.now() - room.lastUsed <= EMPTY_ROOM_LIFETIME) continue;
      this.rooms.delete(room.code);
      this.store?.remove(room.code);
    }
  }

  /** What players may change about themselves before the game starts. */
  private changeMember(code: string, playerId: string, change: (others: Member[]) => Partial<Member>): void {
    const room = this.find(code);
    requireLobby(room);
    const part = change(room.members.filter((member) => member.id !== playerId));
    room.members = room.members.map((member) => (member.id === playerId ? { ...member, ...part } : member));
  }

  private save({ code, hostId, settings, members, game }: Room): void {
    if (!game) return;
    this.store?.save({
      code, hostId, settings, members: members.map(({ id, name, token }) => ({ id, name, token })),
      state: game.state, savedAt: this.now(),
    });
  }

  private find(code: string): Room {
    const room = this.rooms.get(code);
    if (!room) throw new RuleError('There is no room with that code.');
    return room;
  }

  private findAsHost(code: string, playerId: string): Room {
    const room = this.find(code);
    if (actingHost(room) !== playerId) throw new RuleError('Only the host can do that.');
    return room;
  }
}

/** While the host is offline, the first connected player stands in. The host gets the role back on return. */
function actingHost({ hostId, members }: Room): string {
  const connected = members.filter((member) => member.connections > 0);
  return (connected.find((member) => member.id === hostId) ?? connected[0])?.id ?? hostId;
}

function requireLobby(room: Room): void {
  if (room.game) throw new RuleError('The game has already started.');
}

function requireFreeName(others: Member[], name: string): void {
  if (others.some((member) => member.name.toLowerCase() === name.toLowerCase())) {
    throw new RuleError('Someone in that room already has this name.');
  }
}

/** Gives the members the pieces and colors they have in the game, so they keep them when they play again. */
function withLooks(members: Member[], { state }: Game): Member[] {
  return members.map((member) => {
    const player = state.players.find((candidate) => candidate.id === member.id);
    return player ? { ...member, piece: player.piece, color: player.color } : member;
  });
}

function newMember(name: string, others: Member[], now: number): Member {
  const color = PLAYER_COLORS.find((candidate) => others.every((member) => member.color !== candidate))!;
  return { id: randomBytes(6).toString('hex'), name, token: randomBytes(24).toString('hex'), piece: null, color, connections: 0, offlineSince: now };
}
