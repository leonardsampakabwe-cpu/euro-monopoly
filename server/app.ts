import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import { join } from 'node:path';
import sirv from 'sirv';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { RuleError, type Action } from '../src/engine';
import {
  codeSchema, colorSchema, moveSchema, nameSchema, pieceSchema, playerIdSchema, resumeSchema, settingsSchema, type ClientEvents,
  type Reply, type Seat, type ServerEvents,
} from '../src/online/protocol';
import { Rooms } from './rooms';

interface SocketData {
  seat: Seat | null;
}
type GameSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;

/** The web page (when built) and the game server, on one port. Call listen() on the result. */
export function createApp(rooms = new Rooms()): HttpServer {
  const dist = join(import.meta.dirname, '../dist');
  const page = existsSync(dist) ? sirv(dist, { single: true }) : null;
  const http = createServer((request, response) => {
    // Hosting services ask this to see whether the game is up.
    if (request.url === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, rooms: rooms.count }));
      return;
    }
    const notFound = () => { response.writeHead(404).end('Not found. Run "npm run build" first.'); };
    if (page) page(request, response, notFound);
    else notFound();
  });
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>(http, { maxHttpBufferSize: 20_000 });

  const broadcast = (code: string) => { io.to(code).emit('room', rooms.view(code)); };

  io.on('connection', (socket: GameSocket) => {
    socket.data.seat = null;

    const sit = (seat: Seat): Seat => {
      stand();
      socket.data.seat = seat;
      void socket.join(seat.code);
      rooms.connection(seat.code, seat.playerId, 1);
      broadcast(seat.code);
      return seat;
    };
    const stand = () => {
      const { seat } = socket.data;
      if (!seat) return;
      socket.data.seat = null;
      void socket.leave(seat.code);
      rooms.connection(seat.code, seat.playerId, -1);
    };
    const mySeat = (): Seat => {
      if (!socket.data.seat) throw new RuleError('Join a room first.');
      return socket.data.seat;
    };
    /** Runs a room change for this player, then shows everyone the result. */
    const change = (run: (code: string, playerId: string) => void) => {
      const { code, playerId } = mySeat();
      run(code, playerId);
      broadcast(code);
      return null;
    };

    socket.on('createRoom', (name, ack) => answer(ack, () => sit(rooms.create(nameSchema.parse(name)))));
    socket.on('joinRoom', (request, ack) => answer(ack, () => {
      const { code, name } = z.strictObject({ code: codeSchema, name: nameSchema }).parse(request);
      return sit(rooms.join(code, name));
    }));
    socket.on('resume', (request, ack) => answer(ack, () => {
      const { code, token } = resumeSchema.parse(request);
      return sit(rooms.resume(code, token));
    }));
    socket.on('leaveRoom', (ack) => answer(ack, () => {
      const { code, playerId } = mySeat();
      stand();
      rooms.leave(code, playerId);
      showIfOpen(code);
      return null;
    }));
    socket.on('changeName', (name, ack) => answer(ack, () =>
      change((code, playerId) => rooms.changeName(code, playerId, nameSchema.parse(name)))));
    socket.on('chooseColor', (color, ack) => answer(ack, () =>
      change((code, playerId) => rooms.chooseColor(code, playerId, colorSchema.parse(color)))));
    socket.on('choosePiece', (piece, ack) => answer(ack, () =>
      change((code, playerId) => rooms.choosePiece(code, playerId, pieceSchema.parse(piece)))));
    socket.on('changeSettings', (settings, ack) => answer(ack, () =>
      change((code, playerId) => rooms.changeSettings(code, playerId, settingsSchema.parse(settings)))));
    socket.on('startGame', (ack) => answer(ack, () => change((code, playerId) => rooms.start(code, playerId))));
    socket.on('backToLobby', (ack) => answer(ack, () => change((code, playerId) => rooms.backToLobby(code, playerId))));
    socket.on('removePlayer', (targetId, ack) => answer(ack, () =>
      change((code, playerId) => rooms.removePlayer(code, playerId, playerIdSchema.parse(targetId)))));
    // The player comes from the seat, never from the message, so nobody can play for someone else.
    socket.on('move', (move, ack) => answer(ack, () =>
      change((code, playerId) => rooms.move(code, { ...moveSchema.parse(move), playerId } as Action))));

    socket.on('disconnect', () => {
      const code = socket.data.seat?.code;
      stand();
      if (code) showIfOpen(code);
    });
  });

  /** The room may be gone if the last player just left. */
  function showIfOpen(code: string): void {
    try {
      broadcast(code);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
    }
  }

  const cleanup = setInterval(() => rooms.removeOldRooms(), 60 * 60 * 1000);
  const answers = setInterval(() => rooms.skipAbsent().forEach(broadcast), 2000);
  http.on('close', () => {
    clearInterval(cleanup);
    clearInterval(answers);
  });
  return http;
}

function answer<T>(ack: unknown, run: () => T): void {
  // A bad client can send anything, including no callback.
  const reply = (result: Reply<T>) => { if (typeof ack === 'function') ack(result); };
  try {
    reply({ ok: true, value: run() });
  } catch (error) {
    if (error instanceof RuleError) reply({ ok: false, error: error.message });
    else if (error instanceof z.ZodError) reply({ ok: false, error: error.issues[0]?.message ?? 'That did not work.' });
    else {
      console.error(error);
      reply({ ok: false, error: 'Something went wrong on the server.' });
    }
  }
}
