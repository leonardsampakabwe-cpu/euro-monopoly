import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type GameState } from '../src/engine';
import type { ClientEvents, Reply, RoomView, Seat, ServerEvents } from '../src/online/protocol';
import { createApp } from './app';
import { Rooms } from './rooms';
import { fileStore } from './saves';

/** A browser as the server sees it. */
class Browser {
  readonly socket: Socket<ServerEvents, ClientEvents>;
  view: RoomView | null = null;
  seat: Seat | null = null;

  constructor(port: number) {
    this.socket = io(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true });
    this.socket.on('room', (view) => { this.view = view; });
  }

  // Sends anything, including messages a real browser never would.
  async send<T = null>(event: string, ...args: unknown[]): Promise<Reply<T>> {
    const reply = (await (this.socket as unknown as Socket).timeout(2000).emitWithAck(event, ...args)) as Reply<T>;
    if (reply.ok && reply.value && typeof reply.value === 'object' && 'token' in reply.value) this.seat = reply.value as unknown as Seat;
    return reply;
  }
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out');
};

let server: Server;
let port: number;
let browsers: Browser[];
const open = () => {
  const browser = new Browser(port);
  browsers.push(browser);
  return browser;
};

beforeEach(async () => {
  browsers = [];
  server = createApp();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  for (const { socket } of browsers) socket.disconnect();
  await new Promise((resolve) => server.close(resolve));
});

async function startedGame() {
  const anna = open();
  const ben = open();
  await anna.send('createRoom', 'Anna');
  await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
  expect(await anna.send('startGame')).toEqual({ ok: true, value: null });
  await until(() => !!ben.view?.state && !!anna.view?.state);
  return { anna, ben };
}

describe('pieces', () => {
  it('lets each player pick a free piece in the lobby, and keeps it in the game', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    expect(await ben.send('choosePiece', 'car')).toMatchObject({ ok: true });
    expect(await anna.send('choosePiece', 'car')).toMatchObject({ error: 'Ben already has that piece.' });
    expect(await anna.send('choosePiece', 'spaceship')).toMatchObject({ ok: false });
    await until(() => anna.view!.players[1]!.piece === 'car');
    expect(anna.view!.players[0]!.piece).toBeNull();

    // Anna did not pick, so she gets a free one.
    await anna.send('startGame');
    await until(() => !!ben.view?.state);
    expect(ben.view!.state!.players.map((player) => player.piece)).toEqual(['ship', 'car']);
    expect(ben.view!.players.map((player) => player.piece)).toEqual(['ship', 'car']);
    expect(await ben.send('choosePiece', 'penguin')).toMatchObject({ error: 'The game has already started.' });
  });
});

describe('names and colors', () => {
  it('gives everyone their own color, and lets them pick another free one', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    await until(() => anna.view?.players.length === 2);
    const colors = (view: RoomView | null) => view?.players.map((player) => player.color).join();
    expect(colors(anna.view)).toBe('red,blue');
    expect(await ben.send('chooseColor', 'red')).toMatchObject({ error: 'Anna already has that color.' });
    expect(await ben.send('chooseColor', 'gold')).toMatchObject({ ok: false });
    expect(await ben.send('chooseColor', 'teal')).toMatchObject({ ok: true });
    // Blue is free again, so the next player gets it.
    const cleo = open();
    await cleo.send('joinRoom', { code: anna.seat!.code, name: 'Cleo' });
    await until(() => colors(anna.view) === 'red,teal,blue');

    await anna.send('startGame');
    await until(() => !!ben.view?.state);
    expect(ben.view!.state!.players.map((player) => player.color)).toEqual(['red', 'teal', 'blue']);
    expect(await ben.send('chooseColor', 'pink')).toMatchObject({ error: 'The game has already started.' });
  });

  it('lets players change their name until the game starts', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    expect(await ben.send('changeName', ' ANNA ')).toMatchObject({ error: expect.stringContaining('already has this name') });
    expect(await ben.send('changeName', '')).toMatchObject({ error: 'Enter your name.' });
    // Only the letter case of your own name is fine too.
    expect(await ben.send('changeName', 'BEN')).toMatchObject({ ok: true });
    expect(await ben.send('changeName', 'Benno')).toMatchObject({ ok: true });
    await until(() => anna.view?.players[1]?.name === 'Benno');
    await anna.send('startGame');
    await until(() => !!anna.view?.state);
    expect(anna.view!.state!.players[1]!.name).toBe('Benno');
    expect(await ben.send('changeName', 'Ben')).toMatchObject({ error: 'The game has already started.' });
  });
});

describe('lobby', () => {
  it('lets friends join with a code, in any letter case', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', '  Anna ');
    expect(anna.seat!.code).toMatch(/^[A-Z2-9]{5}$/);
    expect(await ben.send('joinRoom', { code: anna.seat!.code.toLowerCase(), name: 'Ben' })).toMatchObject({ ok: true });
    await until(() => anna.view?.players.length === 2);
    expect(anna.view).toMatchObject({ hostId: anna.seat!.playerId, state: null, players: [{ name: 'Anna' }, { name: 'Ben' }] });
    expect(JSON.stringify(ben.view)).not.toContain(anna.seat!.token);
  });

  it('refuses wrong codes, used names and empty names', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    const { code } = anna.seat!;
    expect(await ben.send('joinRoom', { code: 'NOPE1', name: 'Ben' })).toMatchObject({ error: 'There is no room with that code.' });
    expect(await ben.send('joinRoom', { code, name: 'anna' })).toMatchObject({ error: expect.stringContaining('already has this name') });
    expect(await ben.send('joinRoom', { code, name: '  ' })).toMatchObject({ error: 'Enter your name.' });
  });

  it('only lets the host change settings and start', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    expect(await anna.send('startGame')).toMatchObject({ error: 'You need at least 2 players.' });
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    const settings = { ...DEFAULT_SETTINGS, endTrigger: { type: 'turnLimit', rounds: 7 }, bankBuybackRate: 0.3 };
    expect(await ben.send('changeSettings', settings)).toMatchObject({ error: 'Only the host can do that.' });
    expect(await ben.send('startGame')).toMatchObject({ ok: false });
    expect(await anna.send('changeSettings', { ...settings, bankBuybackRate: 0.9 })).toMatchObject({ ok: false });
    expect(await anna.send('changeSettings', settings)).toMatchObject({ ok: true });
    await anna.send('startGame');
    await until(() => !!ben.view?.state);
    expect(ben.view!.state!.settings).toEqual(settings);
  });

  it('gives the room a new host when the host leaves', async () => {
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    await anna.send('leaveRoom');
    await until(() => ben.view?.players.length === 1);
    expect(ben.view!.hostId).toBe(ben.seat!.playerId);
  });
});

describe('a running game', () => {
  it('only accepts moves from the player whose turn it is', async () => {
    const { anna, ben } = await startedGame();
    expect(await ben.send('move', { type: 'rollDice' })).toMatchObject({ ok: false });
    expect(await ben.send('move', { type: 'rollDice', playerId: anna.seat!.playerId })).toMatchObject({ ok: false });
    expect(await anna.send('move', { type: 'rollDice' })).toEqual({ ok: true, value: null });
    await until(() => ben.view!.state!.lastRoll !== null);
    expect(ben.view!.state).toEqual(anna.view!.state);
  });

  it('does not make players wait for their turn to build, trade shares or use the Bank', async () => {
    const { ben } = await startedGame();
    // Not "you cannot do that right now".
    expect(await ben.send('move', { type: 'build', tileId: 'riga', levels: 1 })).toEqual({ ok: false, error: 'You do not own Riga.' });
    expect(await ben.send('move', { type: 'build', levels: 1 })).toMatchObject({ ok: false });
    expect(await ben.send('move', { type: 'buyShares', amount: 100 })).toMatchObject({ ok: true });
    expect(await ben.send('move', { type: 'sellShares', shares: 'all' })).toMatchObject({ ok: true });
    expect(await ben.send('move', { type: 'borrow', amount: 1 })).toEqual({ ok: false, error: 'The most Ben can borrow right now is €0.' });
    expect(await ben.send('move', { type: 'repayBank', amount: 1 })).toEqual({ ok: false, error: 'Ben owes the Bank only €0.' });
  });

  it('refuses broken messages and keeps running', async () => {
    const { anna } = await startedGame();
    const bad = [null, 5, {}, { type: 'hack' }, { type: 'borrow', amount: '5' }, { type: 'borrow', amount: 1.5 },
      { type: 'buyShares', amount: -100 }, { type: 'offerTrade', toId: 'x', give: null, get: null }];
    for (const move of bad) expect(await anna.send('move', move)).toMatchObject({ ok: false });
    (anna.socket as unknown as Socket).emit('startGame');
    expect(await anna.send('move', { type: 'rollDice' })).toMatchObject({ ok: true });
  });

  it('never sends the dice seed or the card order', async () => {
    const { ben } = await startedGame();
    expect(ben.view!.state).toMatchObject({ randomSeed: 0, decks: { chance: [], communityChest: [] } });
  });

  it('keeps the seat of a player who loses connection, and only for them', async () => {
    const { anna, ben } = await startedGame();
    const seat = anna.seat!;
    anna.socket.disconnect();
    await until(() => ben.view!.players.some((player) => !player.connected));

    const stranger = open();
    expect(await stranger.send('resume', { code: seat.code, token: 'guess' })).toMatchObject({ ok: false });
    expect(await stranger.send('joinRoom', { code: seat.code, name: 'Eve' })).toMatchObject({ error: 'That game has already started.' });

    const back = open();
    expect(await back.send('resume', { code: seat.code, token: seat.token })).toMatchObject({ ok: true, value: { playerId: seat.playerId } });
    await until(() => ben.view!.players.every((player) => player.connected));
    expect(await back.send('move', { type: 'rollDice' })).toMatchObject({ ok: true });
  });
});

describe('hosting', () => {
  it('answers a health check', async () => {
    await open().send('createRoom', 'Anna');
    const answer = await fetch(`http://localhost:${port}/health`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true, rooms: 1 });
  });

  it('sends its own clock, so a countdown is the same for everyone', async () => {
    const { ben } = await startedGame();
    expect(Math.abs(ben.view!.now - Date.now())).toBeLessThan(5000);
    expect(ben.view!.now).toBeGreaterThanOrEqual(ben.view!.state!.startedAt);
  });
});

describe('removing a player who left', () => {
  const drop = async (gone: Browser, watcher: Browser) => {
    gone.socket.disconnect();
    await until(() => watcher.view!.players.some((player) => player.id === gone.seat!.playerId && !player.connected));
  };

  async function threePlayers() {
    const cleo = open();
    const anna = open();
    const ben = open();
    await anna.send('createRoom', 'Anna');
    await ben.send('joinRoom', { code: anna.seat!.code, name: 'Ben' });
    await cleo.send('joinRoom', { code: anna.seat!.code, name: 'Cleo' });
    await anna.send('startGame');
    await until(() => browsers.every((browser) => !!browser.view?.state));
    return { anna, ben, cleo };
  }

  it('lets only the host do it, and only when the player is offline', async () => {
    const { anna, ben, cleo } = await threePlayers();
    const cleoId = cleo.seat!.playerId;
    expect(await anna.send('removePlayer', cleoId)).toMatchObject({ error: 'Cleo is connected, so you cannot remove them.' });
    await drop(cleo, anna);
    expect(await ben.send('removePlayer', cleoId)).toMatchObject({ error: 'Only the host can do that.' });
    expect(await anna.send('removePlayer', { id: cleoId })).toMatchObject({ ok: false });
    expect(await anna.send('removePlayer', cleoId)).toEqual({ ok: true, value: null });
    await until(() => ben.view!.players.length === 2);
    expect(ben.view!.state!.players.find((player) => player.id === cleoId)).toMatchObject({ removed: true });

    const back = open();
    expect(await back.send('resume', { code: cleo.seat!.code, token: cleo.seat!.token })).toMatchObject({ error: 'Your seat in that room is gone.' });
  });

  it('lets another player stand in when the host is the one who left', async () => {
    const { anna, ben, cleo } = await threePlayers();
    await drop(anna, ben);
    expect(ben.view!.hostId).toBe(ben.seat!.playerId);
    expect(await cleo.send('removePlayer', anna.seat!.playerId)).toMatchObject({ error: 'Only the host can do that.' });
    // It was Anna's turn, so the game was stuck until now.
    expect(await ben.send('removePlayer', anna.seat!.playerId)).toMatchObject({ ok: true });
    expect(await ben.send('move', { type: 'rollDice' })).toMatchObject({ ok: true });
  });

  it('gives the host role back when the host returns', async () => {
    const { anna, ben } = await threePlayers();
    await drop(anna, ben);
    const back = open();
    await back.send('resume', { code: anna.seat!.code, token: anna.seat!.token });
    await until(() => ben.view!.hostId === anna.seat!.playerId);
  });
});

describe('Rooms', () => {
  it('forgets rooms that stay empty for 12 hours', () => {
    let time = 0;
    const rooms = new Rooms({ now: () => time });
    const empty = rooms.create('Anna');
    const busy = rooms.create('Ben');
    rooms.connection(busy.code, busy.playerId, 1);
    time = 13 * 60 * 60 * 1000;
    rooms.removeOldRooms();
    expect(() => rooms.view(empty.code)).toThrow('no room');
    expect(rooms.view(busy.code).players).toHaveLength(1);
  });

  /** Three players in round 15, just after the Bank offered a property at auction. */
  function invitedRoom(rooms: Rooms) {
    const seats = ['Anna', 'Ben', 'Cleo'].reduce<Seat[]>((all, name) => [...all, all[0] ? rooms.join(all[0].code, name) : rooms.create(name)], []);
    for (const { code, playerId } of seats) rooms.connection(code, playerId, 1);
    const { code, playerId } = seats[0]!;
    rooms.start(code, playerId);
    const room = (rooms as unknown as { rooms: Map<string, { game: { state: GameState } }> }).rooms.get(code)!;
    const waiting = seats.map((seat) => seat.playerId);
    room.game.state.phase = { type: 'auctionInvite', tileId: 'paris', startPrice: 400, waiting, joined: [] };
    return { code, ids: waiting, phase: () => rooms.view(code).state!.phase };
  }

  it('does not let an auction of the Bank wait for players who are offline', () => {
    let time = 0;
    const rooms = new Rooms({ now: () => time });
    const { code, ids: [anna, ben, cleo], phase } = invitedRoom(rooms);
    rooms.connection(code, cleo!, -1);
    time = 60_000;
    // Anna and Ben are still thinking, so Cleo may come back.
    expect(rooms.skipAbsent()).toEqual([]);
    rooms.move(code, { type: 'joinAuction', playerId: ben! });
    rooms.move(code, { type: 'joinAuction', playerId: anna! });
    expect(phase()).toMatchObject({ type: 'auctionInvite', waiting: [cleo] });
    expect(rooms.skipAbsent()).toEqual([code]);
    expect(phase()).toMatchObject({ type: 'auction', bidders: [anna, ben] });
    expect(rooms.skipAbsent()).toEqual([]);
  });

  it('gives a player who lost the connection a moment to come back to an auction', () => {
    let time = 0;
    const rooms = new Rooms({ now: () => time });
    const { code, ids: [anna, ben, cleo], phase } = invitedRoom(rooms);
    rooms.move(code, { type: 'joinAuction', playerId: anna! });
    for (const id of [ben!, cleo!]) rooms.connection(code, id, -1);
    time = 10_000;
    expect(rooms.skipAbsent()).toEqual([]);
    // With nobody there at all, everything just waits.
    rooms.connection(code, anna!, -1);
    time = 60_000;
    expect(rooms.skipAbsent()).toEqual([]);
    rooms.connection(code, anna!, 1);
    expect(rooms.skipAbsent()).toEqual([code]);
    expect(phase().type).toBe('turn');
  });

  it('only returns to the lobby after the game is over', () => {
    const rooms = new Rooms();
    const anna = rooms.create('Anna');
    const ben = rooms.join(anna.code, 'Ben');
    for (const seat of [anna, ben]) rooms.connection(seat.code, seat.playerId, 1);
    rooms.start(anna.code, anna.playerId);
    expect(() => rooms.backToLobby(anna.code, anna.playerId)).toThrow('not over');
  });
});

describe('saved games', () => {
  let folder: string;
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'euro-monopoly-')); });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true, force: true });
  });

  /** A new Rooms on the same folder is what a restarted server has. */
  const startServer = (now = Date.now) => new Rooms({ now, store: fileStore(folder) });
  const startGame = (rooms: Rooms, settings = DEFAULT_SETTINGS, prepare = (_rooms: Rooms, _anna: Seat): void => undefined) => {
    const anna = rooms.create('Anna');
    const ben = rooms.join(anna.code, 'Ben');
    for (const seat of [anna, ben]) rooms.connection(seat.code, seat.playerId, 1);
    prepare(rooms, anna);
    rooms.changeSettings(anna.code, anna.playerId, settings);
    rooms.start(anna.code, anna.playerId);
    return { anna, ben, code: anna.code };
  };
  const stateOf = (rooms: Rooms, code: string) => rooms.view(code).state!;

  it('continues exactly where it stopped after a restart, with the same seats', () => {
    const before = startServer(() => 1000);
    const { anna, ben, code } = startGame(before);
    before.move(code, { type: 'rollDice', playerId: anna.playerId });

    const after = startServer(() => 1000);
    expect(after.count).toBe(1);
    expect(stateOf(after, code)).toEqual(stateOf(before, code));
    expect(after.view(code).hostId).toBe(anna.playerId);
    expect(after.view(code).players.every((player) => !player.connected)).toBe(true);
    expect(after.resume(code, ben.token).playerId).toBe(ben.playerId);
    expect(() => after.resume(code, 'guess')).toThrow('seat');
  });

  it('keeps the colors players picked', () => {
    const before = startServer();
    const { anna, code } = startGame(before, DEFAULT_SETTINGS, (rooms, seat) => rooms.chooseColor(seat.code, seat.playerId, 'pink'));
    before.move(code, { type: 'rollDice', playerId: anna.playerId });
    expect(startServer().view(code).players.map((player) => player.color)).toEqual(['pink', 'blue']);
  });

  it('loads games saved before there were pieces and colors', () => {
    const { code } = startGame(startServer());
    const path = join(folder, `${code}.json`);
    const file = JSON.parse(readFileSync(path, 'utf8'));
    delete file.room.state.rollCount;
    delete file.room.state.rolls;
    for (const player of file.room.state.players) {
      delete player.piece;
      delete player.color;
    }
    writeFileSync(path, JSON.stringify(file));
    const after = startServer();
    expect(stateOf(after, code).players.map((player) => player.piece)).toEqual(['ship', 'penguin']);
    expect(after.view(code).players).toMatchObject([{ piece: 'ship', color: 'red' }, { piece: 'penguin', color: 'blue' }]);
  });

  it('keeps the card order, so the next cards do not change', () => {
    const { code } = startGame(startServer());
    const file = () => JSON.parse(readFileSync(join(folder, `${code}.json`), 'utf8')).room.state.decks;
    const { chance } = file();
    expect(chance).toHaveLength(16);
    startServer();
    expect(file().chance).toEqual(chance);
  });

  it('remembers that a player was removed', () => {
    const before = startServer();
    const { anna, ben, code } = startGame(before);
    before.connection(code, ben.playerId, -1);
    before.removePlayer(code, anna.playerId, ben.playerId);
    const after = startServer();
    expect(() => after.resume(code, ben.token)).toThrow('seat');
    expect(stateOf(after, code).phase.type).toBe('gameOver');
    // Going back to the lobby ends the saved game.
    after.backToLobby(code, anna.playerId);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('does not count the time the server was off towards a time limit', () => {
    const hour = 60 * 60_000;
    const { code } = startGame(startServer(() => 0), { ...DEFAULT_SETTINGS, endTrigger: { type: 'timeLimitMinutes', minutes: 30 } });
    expect(stateOf(startServer(() => 5 * hour), code).startedAt).toBe(5 * hour);
  });

  it('gives players 12 hours to return after a long stop, then deletes the file', () => {
    const day = 24 * 60 * 60_000;
    let time = 0;
    const { code } = startGame(startServer(() => time));
    time = 3 * day;
    const after = startServer(() => time);
    after.removeOldRooms();
    expect(after.count).toBe(1);
    time += day;
    after.removeOldRooms();
    expect(after.count).toBe(0);
    expect(readdirSync(folder)).not.toContain(`${code}.json`);
  });

  it('skips damaged files and files from another board, and still loads the rest', () => {
    const { code } = startGame(startServer());
    const good = readFileSync(join(folder, `${code}.json`), 'utf8');
    const otherBoard = { ...JSON.parse(good), boardLayout: 'old' };
    writeFileSync(join(folder, 'AAAAA.json'), good.slice(0, 200));
    writeFileSync(join(folder, 'BBBBB.json'), JSON.stringify(otherBoard));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(startServer().count).toBe(1);
    expect(log).toHaveBeenCalledTimes(2);
    expect(readdirSync(folder)).toHaveLength(3);
  });

  it('keeps playing when the disk fails', () => {
    const rooms = startServer();
    const { anna, code } = startGame(rooms);
    rmSync(folder, { recursive: true });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rooms.move(code, { type: 'rollDice', playerId: anna.playerId });
    expect(stateOf(rooms, code).lastRoll).not.toBeNull();
    expect(log).toHaveBeenCalled();
  });
});
