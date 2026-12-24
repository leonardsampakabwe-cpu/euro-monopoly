import { playerById, propertiesOf, standings, worthOf, type Game } from '../engine';
import { euro, shareCount } from './format';
import { Button, Dialog, PlayerDot, Row } from './parts';

/** What makes up a player's score. Leaves out what they do not have. */
export function WorthRows({ game, playerId }: { game: Game; playerId: string }) {
  const { shares } = playerById(game.state, playerId);
  const worth = worthOf(game, playerId);
  return (
    <dl className="text-sm">
      <Row label="Cash">{euro(worth.cash)}</Row>
      {shares > 0 && <Row label={`${shareCount(shares)} shares`}>{euro(worth.shares)}</Row>}
      {worth.properties > 0 && <Row label={`Properties (${propertiesOf(game, playerId).length})`}>{euro(worth.properties)}</Row>}
      {worth.buildings > 0 && <Row label="Buildings">{euro(worth.buildings)}</Row>}
      {worth.bankDebt > 0 && <Row label="Owed to the Bank">{euro(-worth.bankDebt)}</Row>}
      {worth.playerLoans !== 0 && (
        <Row label={worth.playerLoans > 0 ? 'Owed by other players' : 'Owed to other players'}>{euro(worth.playerLoans)}</Row>
      )}
      <Row label={<strong className="text-ink">Worth</strong>}>{euro(worth.total)}</Row>
    </dl>
  );
}

/** Why the game ended. */
function endReason({ state }: Game): string {
  const left = state.players.filter((player) => !player.bankrupt);
  if (left.length === 1) return 'Everyone else is out of the game.';
  const { endTrigger } = state.settings;
  switch (endTrigger.type) {
    case 'turnLimit': return `All ${endTrigger.rounds} rounds have been played.`;
    case 'timeLimitMinutes': return `The ${endTrigger.minutes} minutes are over, and the last round is finished.`;
    default: return `${state.players.filter((player) => player.bankrupt && !player.removed).at(-1)?.name ?? 'Someone'} went bankrupt.`;
  }
}

const columns = ['Worth', 'Cash', 'Shares', 'Properties', 'Buildings', 'Owed to the Bank', 'Player loans'];

export function Score({ game, onClose, onPlayAgain }: { game: Game; onClose: () => void; onPlayAgain: (() => void) | null }) {
  const { state } = game;
  const ranking = standings(game);
  const winners = ranking.filter(({ rank }) => rank === 1).map(({ playerId }) => playerById(state, playerId));
  const names = winners.map(({ name }) => name).join(' and ');
  return (
    <Dialog title="Final score" onClose={onClose} wide>
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex gap-2">
          {winners.map(({ id }) => <PlayerDot key={id} state={state} playerId={id} className="size-28" />)}
        </div>
        <p className="text-3xl font-bold text-balance">{names} {winners.length > 1 ? 'share the win' : 'wins'}</p>
        <p>{endReason(game)}</p>
      </div>
      {/* On a phone the table is wider than the screen and scrolls by itself. */}
      <div role="region" aria-label="Score per player" tabIndex={0} className="-mx-5 mt-5 overflow-x-auto px-5">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="py-1 pr-2 text-left align-bottom font-medium">Player</th>
              {columns.map((name) => <th key={name} scope="col" className="py-1 pl-3 text-right align-bottom font-medium">{name}</th>)}
            </tr>
          </thead>
          <tbody>
            {ranking.map(({ playerId, rank }) => {
              const { total, cash, shares, properties, buildings, bankDebt, playerLoans } = worthOf(game, playerId);
              return (
                <tr key={playerId} className={`border-t border-line ${rank === 1 ? 'bg-accent/35' : ''}`}>
                  <th scope="row" className="py-2 pr-2 text-left font-semibold">
                    <span className="flex items-center gap-2">
                      <span className="w-4 text-center">{rank}</span><PlayerDot state={state} playerId={playerId} />{playerById(state, playerId).name}
                    </span>
                  </th>
                  <td className="pl-3 text-right text-base font-bold">{euro(total)}</td>
                  {[cash, shares, properties, buildings, -bankDebt, playerLoans].map((amount, index) => (
                    <td key={columns[index + 1]} className="pl-3 text-right">{amount === 0 ? '–' : euro(amount)}</td>
                  ))}
                </tr>
              );
            })}
            {state.players.filter((player) => player.bankrupt).map((player) => (
              <tr key={player.id} className="border-t border-line text-muted">
                <th scope="row" className="py-2 pr-2 text-left font-semibold">
                  <span className="flex items-center gap-2"><span className="w-4" /><PlayerDot state={state} playerId={player.id} />{player.name}</span>
                </th>
                <td colSpan={columns.length} className="pl-3">{player.removed ? 'Left the game' : 'Bankrupt'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {onPlayAgain ? <Button variant="primary" className="mt-5" onClick={onPlayAgain}>Play again</Button> : <p className="mt-5">The host can start a new game.</p>}
    </Dialog>
  );
}
