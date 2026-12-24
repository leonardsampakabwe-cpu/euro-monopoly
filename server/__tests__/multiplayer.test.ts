import { io as createClient, type Socket } from 'socket.io-client';
import { describe, expect, it } from 'vitest';
import bankJson from '../../data/bank.json';
import boardJson from '../../data/board.json';
import cardsJson from '../../data/cards.json';
import type { BankConfig, BoardConfig, CardsConfig, GameState } from '../../src/engine';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../src/multiplayer/protocol';
import { createMultiplayerServer } from '../index';
import { RoomManager } from '../roomManager';

const bankConfig = bankJson as BankConfig;
const boardConfig = boardJson as BoardConfig;
const cardsConfig = cardsJson as CardsConfig;

type TestClient = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(socket: TestClient, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, (payload: unknown) => resolve(payload as T));
  });
}

describe('Phase 3 — Authoritative Multiplayer Server & RoomManager', () => {
  it('enforces host-only rules, authoritative identity validation, reconnection, and server-side time limits', () => {
    const manager = new RoomManager({ bankConfig, boardConfig, cardsConfig });

    // Host creates room
    const created = manager.createRoom('sock-1', {
      playerName: 'Alice',
      color: '#ef4444',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.roomCode).toHaveLength(6);

    // Guest joins room
    const joined = manager.joinRoom('sock-2', {
      roomCode: created.roomCode,
      playerName: 'Bob',
      color: '#3b82f6',
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    // Guest cannot change lobby rules
    const badRules = manager.updateRules('sock-2', created.roomCode, {
      allowBuildOnPurchaseTurn: false,
      bankBuybackRate: 0.6,
      allowClassicMortgage: false,
      endTrigger: { type: 'timeLimitMinutes', minutes: 10 },
    });
    expect(badRules.ok).toBe(false);

    // Host updates lobby rules to a 10-minute timed match
    const goodRules = manager.updateRules('sock-1', created.roomCode, {
      allowBuildOnPurchaseTurn: false,
      bankBuybackRate: 0.6,
      allowClassicMortgage: false,
      endTrigger: { type: 'timeLimitMinutes', minutes: 10 },
    });
    expect(goodRules.ok).toBe(true);

    // Start game at t = 1_000_000
    const started = manager.startGame('sock-1', created.roomCode, 1_000_000);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.gameState.config.rules.bankBuybackRate).toBe(0.6);

    // Anti-spoofing: Bob's socket cannot act as Alice (p1)
    const spoofedRoll = manager.dispatchGameAction('sock-2', created.roomCode, {
      type: 'ROLL_DICE',
      playerId: 'p1',
    });
    expect(spoofedRoll.ok).toBe(false);

    const spoofedP2P = manager.dispatchGameAction('sock-2', created.roomCode, {
      type: 'OFFER_P2P_LOAN',
      lenderId: 'p1',
      borrowerId: 'p2',
      amount: 500,
    });
    expect(spoofedP2P.ok).toBe(false);

    // Client cannot forge CHECK_TIME_LIMIT
    const forgedClock = manager.dispatchGameAction('sock-1', created.roomCode, {
      type: 'CHECK_TIME_LIMIT',
      nowMs: 99_999_999,
    });
    expect(forgedClock.ok).toBe(false);

    // Alice legitimately buys €200 of shares (10 seconds into the 10-minute match)
    const validBuy = manager.dispatchGameAction(
      'sock-1',
      created.roomCode,
      {
        type: 'BUY_SHARES',
        playerId: 'p1',
        euroAmount: 200,
      },
      1_000_000 + 10_000,
    );
    expect(validBuy.ok).toBe(true);
    if (!validBuy.ok) return;
    expect(validBuy.state.players[0].shares).toBeGreaterThan(0);

    // Disconnect Bob -> seat stays alive, marked disconnected
    const disc = manager.handleDisconnect('sock-2');
    expect(disc?.room?.players.find((p) => p.id === 'p2')?.connected).toBe(false);

    // Wrong reconnect token rejected
    const badRecon = manager.reconnectPlayer('sock-2-new', {
      roomCode: created.roomCode,
      playerId: joined.playerId,
      reconnectToken: 'wrong-token',
    });
    expect(badRecon.ok).toBe(false);

    // Valid reconnect restores Bob with latest authoritative GameState
    const goodRecon = manager.reconnectPlayer('sock-2-new', {
      roomCode: created.roomCode,
      playerId: joined.playerId,
      reconnectToken: joined.reconnectToken,
    });
    expect(goodRecon.ok).toBe(true);
    if (!goodRecon.ok) return;
    expect(goodRecon.room.players.find((p) => p.id === 'p2')?.connected).toBe(true);
    expect(goodRecon.gameState?.players[0].shares).toBeGreaterThan(0);

    // Authoritative server-side time limit expiration
    expect(manager.tickTimeLimits(1_000_000 + 9 * 60_000)).toHaveLength(0);
    const expired = manager.tickTimeLimits(1_000_000 + 10 * 60_000);
    expect(expired).toHaveLength(1);
    expect(expired[0].state.phase).toBe('GAME_OVER');
  });

  it('runs a real Socket.IO room lifecycle, state broadcast, anti-spoof, and reconnection end-to-end', async () => {
    const server = createMultiplayerServer(0);
    const port = await server.start();
    const url = `http://127.0.0.1:${port}`;

    const host: TestClient = createClient(url, { transports: ['websocket'] });
    const guest: TestClient = createClient(url, { transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise<void>((res) => host.once('connect', () => res())),
        new Promise<void>((res) => guest.once('connect', () => res())),
      ]);

      // 0. Health endpoint & static frontend check
      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { ok: boolean; rooms: number };
      expect(healthJson.ok).toBe(true);

      const rootRes = await fetch(`${url}/`);
      expect(rootRes.status).toBe(200);
      const rootHtml = await rootRes.text();
      expect(rootHtml).toContain('Euro Monopoly');

      // 1. Host creates room
      const createRes = await new Promise<
        Parameters<Parameters<ClientToServerEvents['room:create']>[1]>[0]
      >((resolve) => {
        host.emit(
          'room:create',
          {
            playerName: 'Host',
            color: '#10b981',
            rules: {
              allowBuildOnPurchaseTurn: true,
              bankBuybackRate: 0.5,
              allowClassicMortgage: false,
              endTrigger: { type: 'turnLimit', maxRounds: 20 },
            },
          },
          resolve,
        );
      });
      expect(createRes.ok).toBe(true);
      if (!createRes.ok) return;

      // 2. Guest joins room
      const roomUpdatePromise = waitForEvent<{ room: { players: unknown[] } }>(
        host,
        'room:updated',
      );
      const joinRes = await new Promise<
        Parameters<Parameters<ClientToServerEvents['room:join']>[1]>[0]
      >((resolve) => {
        guest.emit(
          'room:join',
          {
            roomCode: createRes.roomCode,
            playerName: 'Guest',
            color: '#f59e0b',
          },
          resolve,
        );
      });
      expect(joinRes.ok).toBe(true);
      if (!joinRes.ok) return;

      const updatedRoom = await roomUpdatePromise;
      expect(updatedRoom.room.players).toHaveLength(2);

      // 3. Host starts match -> both sockets receive authoritative game:state
      const hostStateP = waitForEvent<{ state: GameState }>(host, 'game:state');
      const guestStateP = waitForEvent<{ state: GameState }>(guest, 'game:state');

      const startRes = await new Promise<{ ok: boolean }>((resolve) => {
        host.emit('room:start_game', { roomCode: createRes.roomCode }, resolve);
      });
      expect(startRes.ok).toBe(true);

      const [hostInit, guestInit] = await Promise.all([hostStateP, guestStateP]);
      expect(hostInit.state.phase).toBe('PRE_ROLL');
      expect(guestInit.state.players).toHaveLength(2);

      // 4. Guest tries to roll on Host's turn -> rejected server-side
      const spoofRes = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        guest.emit(
          'game:action',
          {
            roomCode: createRes.roomCode,
            action: { type: 'ROLL_DICE', playerId: createRes.playerId },
          },
          resolve,
        );
      });
      expect(spoofRes.ok).toBe(false);

      // 5. Host rolls dice -> Guest receives broadcast state with updated position & lastDice
      const guestAfterRollP = waitForEvent<{ state: GameState }>(guest, 'game:state');
      const rollRes = await new Promise<{ ok: boolean }>((resolve) => {
        host.emit(
          'game:action',
          {
            roomCode: createRes.roomCode,
            action: { type: 'ROLL_DICE', playerId: createRes.playerId },
          },
          resolve,
        );
      });
      expect(rollRes.ok).toBe(true);

      const guestAfterRoll = await guestAfterRollP;
      expect(guestAfterRoll.state.lastDice).not.toBeNull();
      expect(guestAfterRoll.state.stepCount).toBe(1);

      // 6. Guest disconnects and reconnects with a brand-new socket using reconnectToken
      guest.disconnect();
      const guestReconnected: TestClient = createClient(url, { transports: ['websocket'] });
      await new Promise<void>((res) => guestReconnected.once('connect', () => res()));

      const reconRes = await new Promise<
        Parameters<Parameters<ClientToServerEvents['room:reconnect']>[1]>[0]
      >((resolve) => {
        guestReconnected.emit(
          'room:reconnect',
          {
            roomCode: createRes.roomCode,
            playerId: joinRes.playerId,
            reconnectToken: joinRes.reconnectToken,
          },
          resolve,
        );
      });
      expect(reconRes.ok).toBe(true);
      if (reconRes.ok) {
        expect(reconRes.gameState?.stepCount).toBe(1);
      }

      guestReconnected.disconnect();
    } finally {
      host.disconnect();
      guest.disconnect();
      await server.close();
    }
  });
});
