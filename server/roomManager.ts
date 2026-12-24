import { randomBytes, randomInt } from 'node:crypto';
import {
  applyAction,
  createGame,
  type BankConfig,
  type BoardConfig,
  type CardsConfig,
  type GameAction,
  type GameRulesConfig,
  type GameState,
} from '../src/engine';
import type { RoomPlayer, RoomSummary } from '../src/multiplayer/protocol';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 6;

interface InternalRoomPlayer extends RoomPlayer {
  socketId: string | null;
  reconnectToken: string;
}

interface InternalRoom {
  roomCode: string;
  hostPlayerId: string;
  status: 'LOBBY' | 'IN_GAME';
  rules: GameRulesConfig;
  players: InternalRoomPlayer[];
  gameState: GameState | null;
  nextPlayerNum: number;
}

export interface RoomManagerConfig {
  bankConfig: BankConfig;
  boardConfig: BoardConfig;
  cardsConfig: CardsConfig;
}

function getActionActorId(action: GameAction): string | null {
  switch (action.type) {
    case 'OFFER_P2P_LOAN':
      return action.lenderId;
    case 'OFFER_TRADE':
      return action.fromPlayerId;
    case 'CHECK_TIME_LIMIT':
      return null;
    default:
      return action.playerId;
  }
}

export class RoomManager {
  private readonly bankConfig: BankConfig;
  private readonly boardConfig: BoardConfig;
  private readonly cardsConfig: CardsConfig;
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketToSession = new Map<string, { roomCode: string; playerId: string }>();

  constructor(config: RoomManagerConfig) {
    this.bankConfig = config.bankConfig;
    this.boardConfig = config.boardConfig;
    this.cardsConfig = config.cardsConfig;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not allocate unique room code.');
  }

  private generateToken(): string {
    return randomBytes(24).toString('hex');
  }

  private sanitizeName(name: string, fallback: string): string {
    const trimmed = name.trim().slice(0, 20);
    return trimmed.length > 0 ? trimmed : fallback;
  }

  private sanitizeColor(color: string): string {
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3b82f6';
  }

  private defaultRules(partial?: Partial<GameRulesConfig>): GameRulesConfig {
    return {
      allowBuildOnPurchaseTurn: partial?.allowBuildOnPurchaseTurn ?? true,
      bankBuybackRate:
        partial?.bankBuybackRate ?? this.bankConfig.loans.defaultBankBuybackRate,
      allowClassicMortgage: false,
      endTrigger: partial?.endTrigger ?? { type: 'turnLimit', maxRounds: 30 },
    };
  }

  private toSummary(room: InternalRoom): RoomSummary {
    return {
      roomCode: room.roomCode,
      hostPlayerId: room.hostPlayerId,
      status: room.status,
      rules: room.rules,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        connected: p.connected,
        isHost: p.id === room.hostPlayerId,
      })),
    };
  }

  getRoomSummary(roomCode: string): RoomSummary | null {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? this.toSummary(room) : null;
  }

  getGameState(roomCode: string): GameState | null {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room?.gameState ?? null;
  }

  createRoom(
    socketId: string,
    payload: { playerName: string; color: string; rules?: Partial<GameRulesConfig> },
  ):
    | {
        ok: true;
        roomCode: string;
        playerId: string;
        reconnectToken: string;
        room: RoomSummary;
      }
    | { ok: false; error: string } {
    this.detachSocket(socketId);

    const roomCode = this.generateRoomCode();
    const playerId = 'p1';
    const reconnectToken = this.generateToken();

    const host: InternalRoomPlayer = {
      id: playerId,
      name: this.sanitizeName(payload.playerName, 'Player 1'),
      color: this.sanitizeColor(payload.color),
      connected: true,
      isHost: true,
      socketId,
      reconnectToken,
    };

    const room: InternalRoom = {
      roomCode,
      hostPlayerId: playerId,
      status: 'LOBBY',
      rules: this.defaultRules(payload.rules),
      players: [host],
      gameState: null,
      nextPlayerNum: 2,
    };

    this.rooms.set(roomCode, room);
    this.socketToSession.set(socketId, { roomCode, playerId });

    return {
      ok: true,
      roomCode,
      playerId,
      reconnectToken,
      room: this.toSummary(room),
    };
  }

  joinRoom(
    socketId: string,
    payload: { roomCode: string; playerName: string; color: string },
  ):
    | {
        ok: true;
        roomCode: string;
        playerId: string;
        reconnectToken: string;
        room: RoomSummary;
        gameState: GameState | null;
      }
    | { ok: false; error: string } {
    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` };
    }
    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'This match has already started.' };
    }
    if (room.players.length >= MAX_PLAYERS) {
      return { ok: false, error: `Room is full (max ${MAX_PLAYERS} players).` };
    }

    this.detachSocket(socketId);

    const num = room.nextPlayerNum++;
    const playerId = `p${num}`;
    const reconnectToken = this.generateToken();

    const player: InternalRoomPlayer = {
      id: playerId,
      name: this.sanitizeName(payload.playerName, `Player ${num}`),
      color: this.sanitizeColor(payload.color),
      connected: true,
      isHost: false,
      socketId,
      reconnectToken,
    };

    room.players.push(player);
    this.socketToSession.set(socketId, { roomCode: code, playerId });

    return {
      ok: true,
      roomCode: code,
      playerId,
      reconnectToken,
      room: this.toSummary(room),
      gameState: room.gameState,
    };
  }

  reconnectPlayer(
    socketId: string,
    payload: { roomCode: string; playerId: string; reconnectToken: string },
  ):
    | { ok: true; room: RoomSummary; gameState: GameState | null }
    | { ok: false; error: string } {
    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room no longer exists.' };
    }

    const player = room.players.find((p) => p.id === payload.playerId);
    if (!player || player.reconnectToken !== payload.reconnectToken) {
      return { ok: false, error: 'Invalid reconnection credentials.' };
    }

    // Clear old socket mapping if still present
    if (player.socketId && player.socketId !== socketId) {
      this.socketToSession.delete(player.socketId);
    }

    player.socketId = socketId;
    player.connected = true;
    this.socketToSession.set(socketId, { roomCode: code, playerId: player.id });

    return {
      ok: true,
      room: this.toSummary(room),
      gameState: room.gameState,
    };
  }

  updateRules(
    socketId: string,
    roomCode: string,
    rules: GameRulesConfig,
  ): { ok: true; room: RoomSummary } | { ok: false; error: string } {
    const session = this.socketToSession.get(socketId);
    const code = roomCode.trim().toUpperCase();
    if (!session || session.roomCode !== code) {
      return { ok: false, error: 'Not authenticated in this room.' };
    }
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Rules cannot be changed after the match has started.' };
    }
    if (room.hostPlayerId !== session.playerId) {
      return { ok: false, error: 'Only the host can change lobby rules.' };
    }

    const rate = Number.isFinite(rules.bankBuybackRate)
      ? Math.min(1, Math.max(0.1, rules.bankBuybackRate))
      : this.bankConfig.loans.defaultBankBuybackRate;

    room.rules = {
      allowBuildOnPurchaseTurn: Boolean(rules.allowBuildOnPurchaseTurn),
      bankBuybackRate: rate,
      allowClassicMortgage: false,
      endTrigger: rules.endTrigger,
    };

    return { ok: true, room: this.toSummary(room) };
  }

  updateProfile(
    socketId: string,
    roomCode: string,
    profile: { name: string; color: string },
  ): { ok: true; room: RoomSummary } | { ok: false; error: string } {
    const session = this.socketToSession.get(socketId);
    const code = roomCode.trim().toUpperCase();
    if (!session || session.roomCode !== code) {
      return { ok: false, error: 'Not authenticated in this room.' };
    }
    const room = this.rooms.get(code);
    if (!room || room.status !== 'LOBBY') {
      return { ok: false, error: 'Profile can only be updated in the lobby.' };
    }
    const player = room.players.find((p) => p.id === session.playerId);
    if (!player) return { ok: false, error: 'Player not found.' };

    player.name = this.sanitizeName(profile.name, player.name);
    player.color = this.sanitizeColor(profile.color);

    return { ok: true, room: this.toSummary(room) };
  }

  startGame(
    socketId: string,
    roomCode: string,
    nowMs = Date.now(),
  ): { ok: true; room: RoomSummary; gameState: GameState } | { ok: false; error: string } {
    const session = this.socketToSession.get(socketId);
    const code = roomCode.trim().toUpperCase();
    if (!session || session.roomCode !== code) {
      return { ok: false, error: 'Not authenticated in this room.' };
    }
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostPlayerId !== session.playerId) {
      return { ok: false, error: 'Only the room host can start the match.' };
    }
    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Match is already in progress.' };
    }
    if (room.players.length < 2) {
      return { ok: false, error: 'At least 2 players must join before starting.' };
    }

    const seed = randomInt(1, 0x7fffffff);
    const gameState = createGame({
      bankConfig: this.bankConfig,
      boardConfig: this.boardConfig,
      cardsConfig: this.cardsConfig,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
      })),
      rules: room.rules,
      seed,
      startedAtMs: nowMs,
    });

    room.status = 'IN_GAME';
    room.gameState = gameState;

    return {
      ok: true,
      room: this.toSummary(room),
      gameState,
    };
  }

  dispatchGameAction(
    socketId: string,
    roomCode: string,
    action: GameAction,
    nowMs = Date.now(),
  ): { ok: true; state: GameState } | { ok: false; error: string } {
    const session = this.socketToSession.get(socketId);
    const code = roomCode.trim().toUpperCase();
    if (!session || session.roomCode !== code) {
      return { ok: false, error: 'You are not a member of this room.' };
    }
    const room = this.rooms.get(code);
    if (!room || room.status !== 'IN_GAME' || !room.gameState) {
      return { ok: false, error: 'Match is not currently active.' };
    }

    if (action.type === 'CHECK_TIME_LIMIT') {
      return { ok: false, error: 'Time limits are enforced authoritatively by the server.' };
    }

    // Strict authoritative identity check: prevent any client spoofing another player
    const actorId = getActionActorId(action);
    if (!actorId || actorId !== session.playerId) {
      return {
        ok: false,
        error: 'Action rejected: you can only act on behalf of your own player seat.',
      };
    }

    // Never accept forcedDice from clients
    const res = applyAction(room.gameState, action, { nowMs });
    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    room.gameState = res.state;
    return { ok: true, state: res.state };
  }

  leaveRoom(socketId: string, roomCode: string): { roomCode: string; room: RoomSummary | null } | null {
    const session = this.socketToSession.get(socketId);
    const code = roomCode.trim().toUpperCase();
    if (!session || session.roomCode !== code) return null;

    this.socketToSession.delete(socketId);
    const room = this.rooms.get(code);
    if (!room) return null;

    if (room.status === 'LOBBY') {
      room.players = room.players.filter((p) => p.id !== session.playerId);
      if (room.players.length === 0) {
        this.rooms.delete(code);
        return { roomCode: code, room: null };
      }
      if (room.hostPlayerId === session.playerId) {
        room.hostPlayerId = room.players[0].id;
      }
      return { roomCode: code, room: this.toSummary(room) };
    }

    // In-game: keep seat intact for potential reconnection, mark disconnected
    const player = room.players.find((p) => p.id === session.playerId);
    if (player) {
      player.connected = false;
      player.socketId = null;
    }
    return { roomCode: code, room: this.toSummary(room) };
  }

  handleDisconnect(socketId: string): { roomCode: string; room: RoomSummary | null } | null {
    const session = this.socketToSession.get(socketId);
    if (!session) return null;

    this.socketToSession.delete(socketId);
    const room = this.rooms.get(session.roomCode);
    if (!room) return null;

    const player = room.players.find((p) => p.id === session.playerId);
    if (player && player.socketId === socketId) {
      player.connected = false;
      player.socketId = null;
    }

    // Clean up empty lobby rooms where everyone disconnected
    if (room.status === 'LOBBY' && room.players.every((p) => !p.connected)) {
      this.rooms.delete(session.roomCode);
      return { roomCode: session.roomCode, room: null };
    }

    return { roomCode: session.roomCode, room: this.toSummary(room) };
  }

  private detachSocket(socketId: string): void {
    const existing = this.socketToSession.get(socketId);
    if (existing) {
      this.leaveRoom(socketId, existing.roomCode);
    }
  }

  tickTimeLimits(nowMs = Date.now()): Array<{ roomCode: string; state: GameState }> {
    const updated: Array<{ roomCode: string; state: GameState }> = [];
    for (const room of this.rooms.values()) {
      if (
        room.status !== 'IN_GAME' ||
        !room.gameState ||
        room.gameState.phase === 'GAME_OVER' ||
        room.gameState.config.rules.endTrigger.type !== 'timeLimitMinutes'
      ) {
        continue;
      }

      const res = applyAction(room.gameState, { type: 'CHECK_TIME_LIMIT', nowMs });
      if (res.ok && res.state.phase === 'GAME_OVER') {
        room.gameState = res.state;
        updated.push({ roomCode: room.roomCode, state: res.state });
      }
    }
    return updated;
  }
}
