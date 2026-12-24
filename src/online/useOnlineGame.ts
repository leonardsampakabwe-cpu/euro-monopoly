import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { gameData } from '../data';
import type { Piece, PlayerColor, Settings } from '../engine';
import type { Session } from '../ui/session';
import type { ClientEvents, Reply, RoomView, Seat, ServerEvents } from './protocol';

const SEAT_KEY = 'euro-monopoly.seat';

/** The room of the invite link this page was opened with, or ''. */
export const invitedTo = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();

interface SavedSeat extends Seat {
  name: string;
}

// This tab's seat comes back by itself after a refresh. The copy in localStorage lets a player
// return after closing the tab, but only when they ask, so two tabs can be two players.
function read(storage: 'sessionStorage' | 'localStorage'): SavedSeat | null {
  try {
    return JSON.parse(window[storage].getItem(SEAT_KEY) ?? 'null') as SavedSeat | null;
  } catch {
    return null;
  }
}
function write(storage: 'sessionStorage' | 'localStorage', seat: SavedSeat | null): void {
  try {
    if (seat) window[storage].setItem(SEAT_KEY, JSON.stringify(seat));
    else window[storage].removeItem(SEAT_KEY);
  } catch {
    // Without storage the game still works, but a refresh loses the seat.
  }
}

/** This tab's seat, unless the tab was opened with an invite to another room. */
function seatInThisTab(): SavedSeat | null {
  const seat = read('sessionStorage');
  return invitedTo === '' || invitedTo === seat?.code ? seat : null;
}

function showRoomInAddress(code: string | null): void {
  history.replaceState(null, '', code ? `?room=${code}` : location.pathname);
}

/** The online side of the app: the connection, the room, and moves sent to the server. */
export function useOnlineGame() {
  const [seat, setSeat] = useState(seatInThisTab);
  const [lastSeat, setLastSeat] = useState<SavedSeat | null>(() => read('localStorage'));
  const [view, setView] = useState<RoomView | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seatRef = useRef(seat);
  /** A move is on its way. A double click must not play it twice. */
  const moving = useRef(false);

  const socket = useMemo<Socket<ServerEvents, ClientEvents>>(() => io({ autoConnect: false }), []);

  const keepSeat = (next: SavedSeat | null) => {
    seatRef.current = next;
    setSeat(next);
    write('sessionStorage', next);
    showRoomInAddress(next?.code ?? null);
  };
  const forgetLastSeat = () => {
    setLastSeat(null);
    write('localStorage', null);
  };

  useEffect(() => {
    socket.on('connect', () => {
      setConnected(true);
      const current = seatRef.current;
      if (!current) return;
      socket.emit('resume', { code: current.code, token: current.token }, (reply) => {
        if (reply.ok) return;
        keepSeat(null);
        forgetLastSeat();
        setView(null);
        setError(reply.error);
      });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('room', (room) => {
      setView(room);
      setClockOffset(room.now - Date.now());
    });
    if (seatRef.current) socket.connect();
    return () => {
      socket.off();
      socket.disconnect();
    };
  }, [socket]);

  /** Sends one request and shows the reason if it is refused. */
  const ask = async <T,>(request: (ack: (reply: Reply<T>) => void) => void): Promise<T | undefined> => {
    if (!socket.connected) socket.connect();
    const reply = await new Promise<Reply<T>>((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: 'The server does not answer. Check your connection and try again.' }), 8000);
      request((result) => { clearTimeout(timer); resolve(result); });
    });
    setError(reply.ok ? null : reply.error);
    return reply.ok ? reply.value : undefined;
  };

  const sit = (newSeat: Seat | undefined, name: string) => {
    if (!newSeat) return;
    const saved = { ...newSeat, name };
    keepSeat(saved);
    setLastSeat(saved);
    write('localStorage', saved);
  };
  const leave = async () => {
    const inLobby = !view?.state;
    await ask<null>((ack) => socket.emit('leaveRoom', ack));
    keepSeat(null);
    setView(null);
    if (inLobby) forgetLastSeat();
  };

  const state = view?.state;
  const isHost = !!view && view.hostId === seat?.playerId;
  const session: Session | null = view && seat && state ? {
    game: { data: gameData, state },
    meId: seat.playerId,
    error,
    clearError: () => setError(null),
    leave: () => void leave(),
    offlineIds: new Set(view.players.filter((player) => !player.connected).map((player) => player.id)),
    reconnecting: !connected,
    roomCode: view.code,
    clockOffset,
    playAgain: isHost ? () => void ask<null>((ack) => socket.emit('backToLobby', ack)) : null,
    removePlayer: isHost ? (playerId) => void ask<null>((ack) => socket.emit('removePlayer', playerId, ack)) : null,
    send: async (_playerId, move) => {
      if (moving.current) return false;
      moving.current = true;
      const reply = await ask<null>((ack) => socket.emit('move', move, ack));
      moving.current = false;
      return reply !== undefined;
    },
  } : null;

  return {
    session,
    seat,
    view,
    lastSeat,
    error,
    connected,
    create: async (name: string) => sit(await ask<Seat>((ack) => socket.emit('createRoom', name, ack)), name),
    join: async (code: string, name: string) => sit(await ask<Seat>((ack) => socket.emit('joinRoom', { code, name }, ack)), name),
    rejoin: async () => {
      if (!lastSeat) return;
      const { code, token, name } = lastSeat;
      const newSeat = await ask<Seat>((ack) => socket.emit('resume', { code, token }, ack));
      if (newSeat) sit(newSeat, name);
      else if (socket.connected) forgetLastSeat();
    },
    changeName: async (name: string) => {
      const reply = await ask<null>((ack) => socket.emit('changeName', name, ack));
      if (reply !== undefined && seatRef.current) sit(seatRef.current, name);
    },
    choosePiece: (piece: Piece) => ask<null>((ack) => socket.emit('choosePiece', piece, ack)),
    chooseColor: (color: PlayerColor) => ask<null>((ack) => socket.emit('chooseColor', color, ack)),
    changeSettings: (settings: Settings) => ask<null>((ack) => socket.emit('changeSettings', settings, ack)),
    start: () => ask<null>((ack) => socket.emit('startGame', ack)),
    leave,
  };
}

export type OnlineGame = ReturnType<typeof useOnlineGame>;
