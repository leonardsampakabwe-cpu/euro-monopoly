import { borrow, sellShares } from './bank';
import { sellBuildings, sellDeed } from './property';
import {
  buildingSellPrice, deedBuyback, holdingOf, isPledged, maxBankLoan, playerById, propertiesOf, shareValue,
} from './queries';
import type { Game } from './types';

export interface RescueOptions {
  owed: number;
  cash: number;
  sharesValue: number;
  maxBankLoan: number;
  buildings: { tileId: string; levels: number; value: number }[];
  /** Properties that can go back to the Bank. Any buildings on them must be sold first. */
  deeds: { tileId: string; value: number }[];
  /** Cash the player would have after using every option above. Deals with other players are not counted. */
  mostCash: number;
}

function mostCash(game: Game, playerId: string): number {
  const trial: Game = { data: game.data, state: structuredClone(game.state) };
  const player = playerById(trial.state, playerId);
  if (shareValue(trial.state, player.shares) > 0) sellShares(trial.state, player, 'all');
  // Borrow before selling deeds, because the credit limit depends on them.
  const loan = maxBankLoan(trial, playerId);
  if (loan > 0) borrow(trial, player, loan);
  for (const tile of propertiesOf(trial, playerId)) {
    const { level } = holdingOf(trial.state, tile.id);
    if (level > 0) sellBuildings(trial, player, tile.id, level);
    if (!isPledged(trial.state, tile.id)) sellDeed(trial, player, tile.id);
  }
  return player.cash;
}

/** Every way a player can raise cash alone. Each value is what that option pays if used first. */
export function rescueOptions(game: Game, playerId: string): RescueOptions {
  const { state } = game;
  const player = playerById(state, playerId);
  const owned = propertiesOf(game, playerId);
  return {
    owed: state.debts.filter((debt) => debt.debtorId === playerId).reduce((sum, debt) => sum + debt.amount, 0),
    cash: player.cash,
    sharesValue: shareValue(state, player.shares),
    maxBankLoan: maxBankLoan(game, playerId),
    buildings: owned.flatMap((tile) => {
      const { level } = holdingOf(state, tile.id);
      return tile.type === 'street' && level > 0
        ? [{ tileId: tile.id, levels: level, value: buildingSellPrice(tile, level) }]
        : [];
    }),
    deeds: owned
      .filter((tile) => !isPledged(state, tile.id))
      .map((tile) => ({ tileId: tile.id, value: deedBuyback(game, tile) })),
    mostCash: mostCash(game, playerId),
  };
}
