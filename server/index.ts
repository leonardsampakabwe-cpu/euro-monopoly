import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { BankConfig, BoardConfig, CardsConfig } from '../src/engine';
import type { ClientToServerEvents, ServerToClientEvents } from '../src/multiplayer/protocol';
import { RoomManager } from './roomManager';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');
const distDir = resolve(projectRoot, 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function loadJson<T>(relativePath: string): T {
  const fullPath = resolve(projectRoot, relativePath);
  return JSON.parse(readFileSync(fullPath, 'utf-8')) as T;
}

function serveStaticFrontend(req: IncomingMessage, res: ServerResponse): void {
  const rawUrl = req.url ?? '/';
  const pathname = decodeURIComponent(rawUrl.split('?')[0] || '/');

  if (!existsSync(resolve(distDir, 'index.html'))) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Euro Monopoly Multiplayer Server (run `npm run build` to serve frontend from dist/)');
    return;
  }

  const candidate = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = resolve(distDir, candidate);

  // Prevent directory traversal outside dist/
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    // SPA fallback to index.html
    filePath = resolve(distDir, 'index.html');
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isAsset = pathname.startsWith('/assets/');
  const cacheControl = isAsset
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  const body = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

export function createMultiplayerServer(port = Number(process.env.PORT ?? 3001)) {
  const bankConfig = loadJson<BankConfig>('data/bank.json');
  const boardConfig = loadJson<BoardConfig>('data/board.json');
  const cardsConfig = loadJson<CardsConfig>('data/cards.json');

  const manager = new RoomManager({ bankConfig, boardConfig, cardsConfig });

  const httpServer = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: manager.getRoomCount() }));
      return;
    }
    serveStaticFrontend(req, res);
  });

  const allowedOrigin = process.env.CLIENT_ORIGIN ?? '*';

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: allowedOrigin,
      methods: ['GET', 'POST'],
    },
  });

  io.on('connection', (socket) => {
    socket.on('room:create', (payload, ack) => {
      const res = manager.createRoom(socket.id, payload);
      if (res.ok) {
        socket.join(res.roomCode);
      }
      ack(res);
    });

    socket.on('room:join', (payload, ack) => {
      const res = manager.joinRoom(socket.id, payload);
      if (res.ok) {
        socket.join(res.roomCode);
        io.to(res.roomCode).emit('room:updated', { room: res.room });
      }
      ack(res);
    });

    socket.on('room:reconnect', (payload, ack) => {
      const res = manager.reconnectPlayer(socket.id, payload);
      if (!res.ok) {
        ack(res);
        return;
      }
      const code = payload.roomCode.trim().toUpperCase();
      socket.join(code);
      io.to(code).emit('room:updated', { room: res.room });
      ack({
        ok: true,
        room: res.room,
        gameState: res.gameState,
        serverNowMs: Date.now(),
      });
    });

    socket.on('room:update_rules', (payload, ack) => {
      const res = manager.updateRules(socket.id, payload.roomCode, payload.rules);
      if (!res.ok) {
        ack({ ok: false, error: res.error });
        return;
      }
      io.to(res.room.roomCode).emit('room:updated', { room: res.room });
      ack({ ok: true });
    });

    socket.on('room:update_profile', (payload, ack) => {
      const res = manager.updateProfile(socket.id, payload.roomCode, {
        name: payload.name,
        color: payload.color,
      });
      if (!res.ok) {
        ack({ ok: false, error: res.error });
        return;
      }
      io.to(res.room.roomCode).emit('room:updated', { room: res.room });
      ack({ ok: true });
    });

    socket.on('room:start_game', (payload, ack) => {
      const nowMs = Date.now();
      const res = manager.startGame(socket.id, payload.roomCode, nowMs);
      if (!res.ok) {
        ack({ ok: false, error: res.error });
        return;
      }
      io.to(res.room.roomCode).emit('room:updated', { room: res.room });
      io.to(res.room.roomCode).emit('game:state', {
        state: res.gameState,
        serverNowMs: nowMs,
      });
      ack({ ok: true });
    });

    socket.on('game:action', (payload, ack) => {
      const nowMs = Date.now();
      const res = manager.dispatchGameAction(
        socket.id,
        payload.roomCode,
        payload.action,
        nowMs,
      );
      if (!res.ok) {
        ack({ ok: false, error: res.error });
        socket.emit('game:error', { message: res.error });
        return;
      }
      const code = payload.roomCode.trim().toUpperCase();
      io.to(code).emit('game:state', { state: res.state, serverNowMs: nowMs });
      ack({ ok: true });
    });

    socket.on('room:leave', (payload) => {
      const result = manager.leaveRoom(socket.id, payload.roomCode);
      if (result) {
        socket.leave(result.roomCode);
        if (result.room) {
          io.to(result.roomCode).emit('room:updated', { room: result.room });
        }
      }
    });

    socket.on('disconnect', () => {
      const result = manager.handleDisconnect(socket.id);
      if (result && result.room) {
        io.to(result.roomCode).emit('room:updated', { room: result.room });
      }
    });
  });

  // Authoritative server-side time-limit enforcement (ticks every 1s)
  const timer = setInterval(() => {
    const nowMs = Date.now();
    const expired = manager.tickTimeLimits(nowMs);
    for (const item of expired) {
      io.to(item.roomCode).emit('game:state', {
        state: item.state,
        serverNowMs: nowMs,
      });
    }
  }, 1000);

  function close(): Promise<void> {
    clearInterval(timer);
    return new Promise((resolveClose) => {
      io.close(() => {
        httpServer.close(() => resolveClose());
      });
    });
  }

  return {
    httpServer,
    io,
    manager,
    port,
    close,
    start(): Promise<number> {
      return new Promise((resolvePort) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          const boundPort = typeof addr === 'object' && addr ? addr.port : port;
          resolvePort(boundPort);
        });
      });
    },
  };
}

// Run standalone when executed directly via `tsx server/index.ts`
const isDirectExecution =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(__filename);

if (isDirectExecution) {
  const srv = createMultiplayerServer();
  srv.start().then((boundPort) => {
    console.log(`[Euro Monopoly Server] Listening on http://0.0.0.0:${boundPort}`);
  });
}
