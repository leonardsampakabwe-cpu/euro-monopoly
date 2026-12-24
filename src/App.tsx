import { useEffect, useRef, useState } from 'react';
import bankJson from '../data/bank.json';
import boardJson from '../data/board.json';
import cardsJson from '../data/cards.json';
import { GameView } from './components/GameView';
import { LobbySetup } from './components/LobbySetup';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import {
  applyAction,
  createGame,
  type BankConfig,
  type BoardConfig,
  type CardsConfig,
  type GameAction,
  type GameRulesConfig,
  type GameState,
  type PlayerSetup,
} from './engine';
import type { RoomSummary } from './multiplayer/protocol';
import {
  clearMultiplayerSession,
  createGameSocket,
  loadMultiplayerSession,
  saveMultiplayerSession,
  type GameSocket,
  type StoredSession,
} from './multiplayer/socketClient';

const bankConfig = bankJson as BankConfig;
const boardConfig = boardJson as BoardConfig;
const cardsConfig = cardsJson as CardsConfig;

type PlayMode = 'hotseat' | 'multiplayer';

export function App() {
  const [mode, setMode] = useState<PlayMode>(() =>
    loadMultiplayerSession() ? 'multiplayer' : 'hotseat',
  );

  // Hotseat state
  const [hotseatState, setHotseatState] = useState<GameState | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Multiplayer state
  const socketRef = useRef<GameSocket | null>(null);
  const sessionRef = useRef<StoredSession | null>(loadMultiplayerSession());
  const [socketConnected, setSocketConnected] = useState(false);
  const [mpRoom, setMpRoom] = useState<RoomSummary | null>(null);
  const [mpGameState, setMpGameState] = useState<GameState | null>(null);
  const [mpPlayerId, setMpPlayerId] = useState<string | null>(
    () => sessionRef.current?.playerId ?? null,
  );
  const [mpError, setMpError] = useState<string | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);

  // Connect Socket.IO when in multiplayer mode (with automatic session reconnection)
  useEffect(() => {
    if (mode !== 'multiplayer') {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    const socket = createGameSocket();
    socketRef.current = socket;

    const attemptReconnect = () => {
      const saved = sessionRef.current;
      if (!saved) return;
      socket.emit('room:reconnect', saved, (res) => {
        if (res.ok) {
          setMpRoom(res.room);
          setMpGameState(res.gameState);
          setMpPlayerId(saved.playerId);
          setServerClockOffsetMs(res.serverNowMs - Date.now());
          setMpError(null);
        } else {
          clearMultiplayerSession();
          sessionRef.current = null;
          setMpRoom(null);
          setMpGameState(null);
          setMpPlayerId(null);
        }
      });
    };

    socket.on('connect', () => {
      setSocketConnected(true);
      attemptReconnect();
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('room:updated', ({ room }) => {
      setMpRoom(room);
    });

    socket.on('game:state', ({ state, serverNowMs }) => {
      setMpGameState(state);
      setServerClockOffsetMs(serverNowMs - Date.now());
      setErrorToast(null);
    });

    socket.on('game:error', ({ message }) => {
      setErrorToast(message);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [mode]);

  const activeState = mode === 'hotseat' ? hotseatState : mpGameState;

  // Tick 1s timer for timed matches (authoritative check in hotseat; visual countdown in multiplayer)
  const isTimedMatch =
    activeState !== null &&
    activeState.phase !== 'GAME_OVER' &&
    activeState.config.rules.endTrigger.type === 'timeLimitMinutes';

  useEffect(() => {
    if (!isTimedMatch) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (mode === 'hotseat') {
        setHotseatState((prev) => {
          if (!prev || prev.phase === 'GAME_OVER') return prev;
          const res = applyAction(prev, { type: 'CHECK_TIME_LIMIT', nowMs: current });
          return res.ok ? res.state : prev;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isTimedMatch, mode]);

  // Hotseat handlers
  function handleStartHotseat(players: PlayerSetup[], rules: GameRulesConfig) {
    const startMs = Date.now();
    setNowMs(startMs);
    const seed = Math.floor(Math.random() * 0xffffffff);
    const initial = createGame({
      bankConfig,
      boardConfig,
      cardsConfig,
      players,
      rules,
      seed,
      startedAtMs: startMs,
    });
    setErrorToast(null);
    setHotseatState(initial);
  }

  function handleHotseatDispatch(action: GameAction) {
    setHotseatState((prev) => {
      if (!prev) return prev;
      const res = applyAction(prev, action, { nowMs: Date.now() });
      if (!res.ok) {
        setErrorToast(res.error);
        return prev;
      }
      setErrorToast(null);
      return res.state;
    });
  }

  // Multiplayer handlers
  function handleCreateRoom(playerName: string, color: string, rules: GameRulesConfig) {
    const socket = socketRef.current;
    if (!socket) return;
    setMpError(null);
    socket.emit('room:create', { playerName, color, rules }, (res) => {
      if (!res.ok) {
        setMpError(res.error);
        return;
      }
      const nextSession: StoredSession = {
        roomCode: res.roomCode,
        playerId: res.playerId,
        reconnectToken: res.reconnectToken,
      };
      sessionRef.current = nextSession;
      saveMultiplayerSession(nextSession);
      setMpPlayerId(res.playerId);
      setMpRoom(res.room);
      setMpGameState(null);
    });
  }

  function handleJoinRoom(roomCode: string, playerName: string, color: string) {
    const socket = socketRef.current;
    if (!socket) return;
    setMpError(null);
    socket.emit('room:join', { roomCode, playerName, color }, (res) => {
      if (!res.ok) {
        setMpError(res.error);
        return;
      }
      const nextSession: StoredSession = {
        roomCode: res.roomCode,
        playerId: res.playerId,
        reconnectToken: res.reconnectToken,
      };
      sessionRef.current = nextSession;
      saveMultiplayerSession(nextSession);
      setMpPlayerId(res.playerId);
      setMpRoom(res.room);
      setMpGameState(res.gameState);
    });
  }

  function handleUpdateRules(rules: GameRulesConfig) {
    const socket = socketRef.current;
    if (!socket || !mpRoom) return;
    socket.emit('room:update_rules', { roomCode: mpRoom.roomCode, rules }, (res) => {
      if (!res.ok) setMpError(res.error);
    });
  }

  function handleStartMultiplayerGame() {
    const socket = socketRef.current;
    if (!socket || !mpRoom) return;
    setMpError(null);
    socket.emit('room:start_game', { roomCode: mpRoom.roomCode }, (res) => {
      if (!res.ok) setMpError(res.error);
    });
  }

  function handleLeaveMultiplayerRoom() {
    const socket = socketRef.current;
    if (socket && mpRoom) {
      socket.emit('room:leave', { roomCode: mpRoom.roomCode });
    }
    clearMultiplayerSession();
    sessionRef.current = null;
    setMpRoom(null);
    setMpGameState(null);
    setMpPlayerId(null);
    setMpError(null);
    setErrorToast(null);
  }

  function handleMultiplayerDispatch(action: GameAction) {
    const socket = socketRef.current;
    if (!socket || !mpRoom) return;
    socket.emit('game:action', { roomCode: mpRoom.roomCode, action }, (res) => {
      if (!res.ok) {
        setErrorToast(res.error);
      } else {
        setErrorToast(null);
      }
    });
  }

  // Render active GameView (Hotseat OR Multiplayer)
  if (activeState) {
    let remainingSeconds: number | null = null;
    if (activeState.config.rules.endTrigger.type === 'timeLimitMinutes') {
      const effectiveNow = mode === 'multiplayer' ? nowMs + serverClockOffsetMs : nowMs;
      const limitMs = activeState.config.rules.endTrigger.minutes * 60_000;
      remainingSeconds = Math.max(
        0,
        Math.ceil((limitMs - (effectiveNow - activeState.startedAtMs)) / 1000),
      );
    }

    const modeLabel =
      mode === 'hotseat'
        ? 'Local Hotseat'
        : `Room ${mpRoom?.roomCode ?? ''} · ${socketConnected ? 'Live' : 'Reconnecting...'}`;

    return (
      <GameView
        state={activeState}
        localPlayerId={mode === 'hotseat' ? null : mpPlayerId}
        modeLabel={modeLabel}
        errorToast={errorToast}
        remainingSeconds={remainingSeconds}
        onClearError={() => setErrorToast(null)}
        onDispatch={mode === 'hotseat' ? handleHotseatDispatch : handleMultiplayerDispatch}
        onExitToLobby={() => {
          if (mode === 'hotseat') {
            setErrorToast(null);
            setHotseatState(null);
          } else {
            handleLeaveMultiplayerRoom();
          }
        }}
      />
    );
  }

  // Top-level Lobby with Hotseat / Multiplayer toggle
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="pt-6 px-4 flex justify-center">
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1 shadow-lg">
          <button
            type="button"
            onClick={() => setMode('hotseat')}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
              mode === 'hotseat'
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Local Hotseat
          </button>
          <button
            type="button"
            onClick={() => setMode('multiplayer')}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
              mode === 'multiplayer'
                ? 'bg-sky-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Online Multiplayer
          </button>
        </div>
      </div>

      {mode === 'hotseat' ? (
        <LobbySetup
          bankConfig={bankConfig}
          boardConfig={boardConfig}
          onStartGame={handleStartHotseat}
        />
      ) : (
        <div className="p-4 md:p-8">
          <MultiplayerLobby
            bankConfig={bankConfig}
            connected={socketConnected}
            room={mpRoom}
            myPlayerId={mpPlayerId}
            error={mpError}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onUpdateRules={handleUpdateRules}
            onStartGame={handleStartMultiplayerGame}
            onLeaveRoom={handleLeaveMultiplayerRoom}
          />
        </div>
      )}
    </div>
  );
}
