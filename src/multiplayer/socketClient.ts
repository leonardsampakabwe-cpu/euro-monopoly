import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from './protocol';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface StoredSession {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
}

const SESSION_KEY = 'euro-monopoly-mp-session-v1';

export function saveMultiplayerSession(session: StoredSession): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function loadMultiplayerSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (parsed.roomCode && parsed.playerId && parsed.reconnectToken) {
      return {
        roomCode: parsed.roomCode,
        playerId: parsed.playerId,
        reconnectToken: parsed.reconnectToken,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearMultiplayerSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function createGameSocket(): GameSocket {
  const serverUrl = (import.meta.env.VITE_SERVER_URL as string | undefined) || undefined;
  return io(serverUrl, {
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
  });
}
