import { useState } from 'react';
import type { BankConfig, EndTrigger, GameRulesConfig } from '../engine';
import type { RoomSummary } from '../multiplayer/protocol';

const PRESET_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899'];

interface MultiplayerLobbyProps {
  bankConfig: BankConfig;
  connected: boolean;
  room: RoomSummary | null;
  myPlayerId: string | null;
  error: string | null;
  onCreateRoom: (playerName: string, color: string, rules: GameRulesConfig) => void;
  onJoinRoom: (roomCode: string, playerName: string, color: string) => void;
  onUpdateRules: (rules: GameRulesConfig) => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
}

export function MultiplayerLobby({
  bankConfig,
  connected,
  room,
  myPlayerId,
  error,
  onCreateRoom,
  onJoinRoom,
  onUpdateRules,
  onStartGame,
  onLeaveRoom,
}: MultiplayerLobbyProps) {
  const [playerName, setPlayerName] = useState('Player');
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const [allowBuildOnPurchaseTurn, setAllowBuildOnPurchaseTurn] = useState(true);
  const [bankBuybackRate, setBankBuybackRate] = useState(
    bankConfig.loans.defaultBankBuybackRate,
  );
  const [endTriggerType, setEndTriggerType] = useState<EndTrigger['type']>('turnLimit');
  const [maxRounds, setMaxRounds] = useState(30);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(30);

  function buildRules(
    nextAllowBuild = allowBuildOnPurchaseTurn,
    nextRate = bankBuybackRate,
    nextTriggerType = endTriggerType,
    nextRounds = maxRounds,
    nextMinutes = timeLimitMinutes,
  ): GameRulesConfig {
    let endTrigger: EndTrigger;
    if (nextTriggerType === 'turnLimit') {
      endTrigger = { type: 'turnLimit', maxRounds: Math.max(1, nextRounds) };
    } else if (nextTriggerType === 'timeLimitMinutes') {
      endTrigger = { type: 'timeLimitMinutes', minutes: Math.max(1, nextMinutes) };
    } else if (nextTriggerType === 'firstBankruptcy') {
      endTrigger = { type: 'firstBankruptcy' };
    } else {
      endTrigger = { type: 'lastPlayerStanding' };
    }

    return {
      allowBuildOnPurchaseTurn: nextAllowBuild,
      bankBuybackRate: nextRate,
      allowClassicMortgage: false,
      endTrigger,
    };
  }

  // WAITING ROOM VIEW (after creating or joining)
  if (room) {
    const isHost = room.hostPlayerId === myPlayerId;
    const activeRules = room.rules;

    function pushHostRules(updated: GameRulesConfig) {
      if (!isHost) return;
      onUpdateRules(updated);
    }

    function copyCode() {
      navigator.clipboard?.writeText(room!.roomCode).catch(() => {});
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }

    return (
      <div className="max-w-3xl w-full mx-auto rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {connected ? 'Connected to Multiplayer Server' : 'Reconnecting...'}
              </span>
            </div>
            <h2 className="text-xl font-bold text-white mt-1">
              Room{' '}
              <span className="font-mono tracking-widest text-emerald-300">
                {room.roomCode}
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyCode}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3.5 py-2 text-xs font-bold text-emerald-200 cursor-pointer"
            >
              {copied ? 'Copied!' : 'Copy Room Code'}
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Leave
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Players List */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Players ({room.players.length}/6)
            </h3>
            <div className="space-y-2">
              {room.players.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-4 h-4 rounded-full border-2 border-white/80"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="text-sm font-semibold text-slate-100">
                      {p.name}
                      {p.id === myPlayerId && (
                        <span className="ml-1.5 text-[10px] text-sky-400">(You)</span>
                      )}
                    </span>
                    {p.isHost && (
                      <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        HOST
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-mono ${
                      p.connected ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {p.connected ? 'Online' : 'Offline'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Match Rules (Editable by Host, Read-only for Guests) */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Lobby Rules {isHost ? '(Host Controls)' : '(Set by Host)'}
            </h3>

            <label className="block space-y-1">
              <span className="text-xs text-slate-400">End Trigger</span>
              <select
                disabled={!isHost}
                value={activeRules.endTrigger.type}
                onChange={(e) => {
                  const t = e.target.value as EndTrigger['type'];
                  let nextTrigger: EndTrigger;
                  if (t === 'turnLimit') nextTrigger = { type: 'turnLimit', maxRounds: 30 };
                  else if (t === 'timeLimitMinutes')
                    nextTrigger = { type: 'timeLimitMinutes', minutes: 30 };
                  else if (t === 'firstBankruptcy') nextTrigger = { type: 'firstBankruptcy' };
                  else nextTrigger = { type: 'lastPlayerStanding' };
                  pushHostRules({ ...activeRules, endTrigger: nextTrigger });
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 disabled:opacity-60"
              >
                <option value="turnLimit">Turn Limit (Rounds)</option>
                <option value="timeLimitMinutes">Time Limit (Minutes)</option>
                <option value="firstBankruptcy">First Bankruptcy</option>
                <option value="lastPlayerStanding">Last Player Standing</option>
              </select>
            </label>

            {activeRules.endTrigger.type === 'turnLimit' && (
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Max Rounds</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  disabled={!isHost}
                  value={activeRules.endTrigger.maxRounds}
                  onChange={(e) =>
                    pushHostRules({
                      ...activeRules,
                      endTrigger: {
                        type: 'turnLimit',
                        maxRounds: Math.max(1, parseInt(e.target.value, 10) || 1),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100 disabled:opacity-60"
                />
              </label>
            )}

            {activeRules.endTrigger.type === 'timeLimitMinutes' && (
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Duration (Minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={240}
                  disabled={!isHost}
                  value={activeRules.endTrigger.minutes}
                  onChange={(e) =>
                    pushHostRules({
                      ...activeRules,
                      endTrigger: {
                        type: 'timeLimitMinutes',
                        minutes: Math.max(1, parseInt(e.target.value, 10) || 1),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100 disabled:opacity-60"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Deed Buyback Rate</span>
              <select
                disabled={!isHost}
                value={activeRules.bankBuybackRate}
                onChange={(e) =>
                  pushHostRules({
                    ...activeRules,
                    bankBuybackRate: parseFloat(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 disabled:opacity-60"
              >
                <option value={0.4}>40%</option>
                <option value={0.5}>50% (Default)</option>
                <option value={0.6}>60%</option>
                <option value={0.75}>75%</option>
              </select>
            </label>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
              <input
                type="checkbox"
                disabled={!isHost}
                checked={activeRules.allowBuildOnPurchaseTurn}
                onChange={(e) =>
                  pushHostRules({
                    ...activeRules,
                    allowBuildOnPurchaseTurn: e.target.checked,
                  })
                }
                className="accent-emerald-500"
              />
              <span className="text-slate-200">Allow building on purchase turn</span>
            </label>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            Share code <span className="font-mono font-bold text-slate-200">{room.roomCode}</span>{' '}
            with friends so they can join. Refreshing automatically reconnects your seat.
          </p>
          {isHost ? (
            <button
              type="button"
              disabled={room.players.length < 2 || !connected}
              onClick={onStartGame}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-5 py-2.5 text-sm cursor-pointer shrink-0"
            >
              {room.players.length < 2 ? 'Waiting for 2+ Players' : 'Start Match'}
            </button>
          ) : (
            <span className="text-xs font-semibold text-amber-300 shrink-0">
              Waiting for host to start...
            </span>
          )}
        </div>
      </div>
    );
  }

  // CREATE OR JOIN ROOM VIEW
  return (
    <div className="max-w-3xl w-full mx-auto rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Online Multiplayer</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Authoritative Socket.IO server with room codes, turn validation, and auto-reconnection.
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-[11px] font-semibold border ${
            connected
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
          }`}
        >
          {connected ? '● Server Online' : '○ Server Offline (run npm run server)'}
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Player Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <label className="space-y-1.5 block">
          <span className="text-xs text-slate-400 block">Your Display Name</span>
          <input
            type="text"
            maxLength={20}
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <div className="space-y-1.5">
          <span className="text-xs text-slate-400 block">Token Color</span>
          <div className="flex items-center gap-2 pt-1">
            {PRESET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setColor(hex)}
                style={{ backgroundColor: hex }}
                className={`w-7 h-7 rounded-full border-2 cursor-pointer transition ${
                  color === hex ? 'border-white scale-110 ring-2 ring-amber-300' : 'border-slate-700'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Create vs Join */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Create Room */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Create a New Room</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400">End Trigger</span>
                <select
                  value={endTriggerType}
                  onChange={(e) => setEndTriggerType(e.target.value as EndTrigger['type'])}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value="turnLimit">Turn Limit</option>
                  <option value="timeLimitMinutes">Time Limit</option>
                  <option value="firstBankruptcy">First Bankruptcy</option>
                  <option value="lastPlayerStanding">Last Standing</option>
                </select>
              </label>

              {endTriggerType === 'turnLimit' && (
                <label className="space-y-1 block">
                  <span className="text-[11px] text-slate-400">Rounds</span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
              )}

              {endTriggerType === 'timeLimitMinutes' && (
                <label className="space-y-1 block">
                  <span className="text-[11px] text-slate-400">Minutes</span>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={timeLimitMinutes}
                    onChange={(e) =>
                      setTimeLimitMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
              )}

              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400">Buyback Rate</span>
                <select
                  value={bankBuybackRate}
                  onChange={(e) => setBankBuybackRate(parseFloat(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value={0.4}>40%</option>
                  <option value={0.5}>50%</option>
                  <option value={0.6}>60%</option>
                  <option value={0.75}>75%</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allowBuildOnPurchaseTurn}
                onChange={(e) => setAllowBuildOnPurchaseTurn(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Build on purchase turn</span>
            </label>
          </div>

          <button
            type="button"
            disabled={!connected}
            onClick={() => onCreateRoom(playerName, color, buildRules())}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold py-2.5 text-sm cursor-pointer"
          >
            Create Room
          </button>
        </div>

        {/* Join Room */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Join Existing Room</h3>
            <p className="text-xs text-slate-400">
              Enter the 6-character code from the room host.
            </p>
            <input
              type="text"
              maxLength={6}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. X7K9Q2"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest uppercase text-amber-300 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={!connected || joinCode.trim().length < 4}
            onClick={() => onJoinRoom(joinCode.trim().toUpperCase(), playerName, color)}
            className="w-full rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold py-2.5 text-sm cursor-pointer"
          >
            Join Room
          </button>
        </div>
      </div>
    </div>
  );
}
