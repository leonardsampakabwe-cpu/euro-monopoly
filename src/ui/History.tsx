import type { GameState, LogEntry } from '../engine';
import { euroCents } from './format';
import { PlayerDot } from './parts';

/** One thing that happened. The name of the player stands out, so you can find your own lines. */
function Line({ state, line }: { state: GameState; line: LogEntry }) {
  const player = state.players.find(({ id }) => id === line.playerId);
  const name = player && line.text.startsWith(player.name) ? player.name : '';
  return <><strong className="font-semibold">{name}</strong>{line.text.slice(name.length)}</>;
}

/** How far the share price moved. The short form is for lists that are only about the price. */
export function PriceMove({ change, short = false, className = '' }: { change: number; short?: boolean; className?: string }) {
  if (change === 0) return null;
  return (
    <span className={`font-semibold whitespace-nowrap tabular-nums ${change > 0 ? 'text-gain' : 'text-danger'} ${className}`}>
      {short ? `${change > 0 ? '+' : ''}${euroCents(change)}` : `Shares ${change > 0 ? 'up' : 'down'} ${euroCents(Math.abs(change))}`}
    </span>
  );
}

/** The last things that happened, newest first. A phone only has room for one. */
export function Latest({ state }: { state: GameState }) {
  const lines = state.log.slice(-3).reverse();
  if (lines.length === 0) return <p className="text-sm text-muted">What happens in the game shows here.</p>;
  return (
    <ol aria-live="polite" className="space-y-1 text-sm text-balance">
      {lines.map((line, index) => (
        <li key={line.id} className={index > 0 ? 'hidden text-muted @min-[34rem]:block' : 'line-clamp-3'}>
          <Line state={state} line={line} />{' '}<PriceMove change={line.priceChange} />
        </li>
      ))}
    </ol>
  );
}

/** Everything the game still remembers, newest first, by round. */
export function History({ state }: { state: GameState }) {
  if (state.log.length === 0) return <p className="text-muted">Everything that happens in the game shows here.</p>;
  const rounds = [...new Set(state.log.map((line) => line.round))].reverse();
  return (
    <div className="max-h-[36rem] space-y-4 overflow-y-auto overscroll-contain">
      {rounds.map((round) => {
        const lines = state.log.filter((line) => line.round === round).reverse();
        return (
          <section key={round}>
            <h3 className="sticky top-0 bg-panel pb-1 font-bold">Round {round}</h3>
            <ol className="space-y-1.5 text-sm">
              {lines.map((line, index) => (
                <li key={line.id} className="flex gap-2.5">
                  <span className="w-7 shrink-0">
                    {/* Once for each run of lines by the same player. */}
                    {line.playerId !== null && line.playerId !== lines[index - 1]?.playerId && (
                      <PlayerDot state={state} playerId={line.playerId} className="size-7" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 py-1 text-pretty"><Line state={state} line={line} /><PriceMove change={line.priceChange} className="block" /></span>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
