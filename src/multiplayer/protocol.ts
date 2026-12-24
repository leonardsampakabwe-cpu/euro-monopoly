import type { GameAction, GameRulesConfig, GameState } from '../engine';

export interface RoomPlayer {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  isHost: boolean;
}

export interface RoomSummary {
  roomCode: string;
  hostPlayerId: string;
  status: 'LOBBY' | 'IN_GAME';
  rules: GameRulesConfig;
  players: RoomPlayer[];
}

export interface CreateRoomPayload {
  playerName: string;
  color: string;
  rules?: Partial<GameRulesConfig>;
}

export type CreateRoomAck =
  | {
      ok: true;
      roomCode: string;
      playerId: string;
      reconnectToken: string;
      room: RoomSummary;
    }
  | { ok: false; error: string };

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
  color: string;
}

export type JoinRoomAck =
  | {
      ok: true;
      roomCode: string;
      playerId: string;
      reconnectToken: string;
      room: RoomSummary;
      gameState: GameState | null;
    }
  | { ok: false; error: string };

export interface ReconnectPayload {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
}

export type ReconnectAck =
  | {
      ok: true;
      room: RoomSummary;
      gameState: GameState | null;
      serverNowMs: number;
    }
  | { ok: false; error: string };

export type SimpleAck = { ok: true } | { ok: false; error: string };

export interface ClientToServerEvents {
  'room:create': (payload: CreateRoomPayload, ack: (res: CreateRoomAck) => void) => void;
  'room:join': (payload: JoinRoomPayload, ack: (res: JoinRoomAck) => void) => void;
  'room:reconnect': (payload: ReconnectPayload, ack: (res: ReconnectAck) => void) => void;
  'room:update_rules': (
    payload: { roomCode: string; rules: GameRulesConfig },
    ack: (res: SimpleAck) => void,
  ) => void;
  'room:update_profile': (
    payload: { roomCode: string; name: string; color: string },
    ack: (res: SimpleAck) => void,
  ) => void;
  'room:start_game': (
    payload: { roomCode: string },
    ack: (res: SimpleAck) => void,
  ) => void;
  'room:leave': (payload: { roomCode: string }) => void;
  'game:action': (
    payload: { roomCode: string; action: GameAction },
    ack: (res: SimpleAck) => void,
  ) => void;
}

export interface ServerToClientEvents {
  'room:updated': (payload: { room: RoomSummary }) => void;
  'game:state': (payload: { state: GameState; serverNowMs: number }) => void;
  'game:error': (payload: { message: string }) => void;
}
