import {
  applyBankOutflow,
  applyNormalBankInflow,
  calculateAvailableCredit,
  calculateSharePrice,
  isOwnableTile,
  rankPlayers,
} from './economy';
import { rollTwoDice } from './rng';
import {
  calculateRent,
  countPlayerBuildings,
  findNearestTileOfType,
  getDeedBuybackQuote,
  getDowngradeQuote,
  getTile,
  getUpgradeQuote,
  type RentOverrides,
} from './rules';
import type {
  ActionOptions,
  ActionResult,
  CardConfig,
  GameAction,
  GameState,
  PlayerState,
} from './types';

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

function getPlayer(state: GameState, playerId: string): PlayerState | undefined {
  return state.players.find((p) => p.id === playerId);
}

function isPlayersTurn(state: GameState, playerId: string): boolean {
  return state.players[state.currentPlayerIndex]?.id === playerId;
}

function isOwnTurnOrDebtSelf(state: GameState, playerId: string): boolean {
  if (state.phase === 'DEBT_RESOLUTION') {
    return state.pendingDebts[0]?.debtorId === playerId;
  }
  return (
    isPlayersTurn(state, playerId) &&
    (state.phase === 'PRE_ROLL' || state.phase === 'POST_ROLL')
  );
}

function findJailTileId(state: GameState): number {
  const jailTile = state.config.board.tiles.find((t) => t.type === 'jail');
  return jailTile ? jailTile.id : 10;
}

function finalizeGame(state: GameState, reason: string): void {
  const rankings = rankPlayers(state);
  state.phase = 'GAME_OVER';
  state.gameOverReason = reason;
  state.finalRankings = rankings;
  state.winnerId = rankings[0]?.playerId ?? null;
  state.canRollAgain = false;
  state.pendingDebts = [];
}

function checkTimeTrigger(state: GameState, nowMs?: number): boolean {
  if (state.phase === 'GAME_OVER' || nowMs === undefined) return false;
  const trigger = state.config.rules.endTrigger;
  if (trigger.type !== 'timeLimitMinutes') return false;
  const elapsedMs = nowMs - state.startedAtMs;
  if (elapsedMs >= trigger.minutes * 60_000) {
    finalizeGame(state, `Time limit of ${trigger.minutes} minutes reached.`);
    return true;
  }
  return false;
}

function advanceTurnToNextPlayer(state: GameState): boolean {
  const count = state.players.length;
  const startIdx = state.currentPlayerIndex;

  for (let offset = 1; offset <= count; offset++) {
    const nextIdx = (startIdx + offset) % count;
    if (!state.players[nextIdx].isBankrupt) {
      const wrapped = nextIdx <= startIdx;
      state.currentPlayerIndex = nextIdx;
      state.consecutiveDoubles = 0;
      state.canRollAgain = false;
      state.purchasedTileIdThisTurn = null;
      state.lastDrawnCard = null;
      state.phase = 'PRE_ROLL';

      if (wrapped) {
        state.round += 1;
        const trigger = state.config.rules.endTrigger;
        if (trigger.type === 'turnLimit' && state.round > trigger.maxRounds) {
          state.round = trigger.maxRounds;
          finalizeGame(state, `Turn limit of ${trigger.maxRounds} rounds completed.`);
          return true;
        }
      }
      return false;
    }
  }

  finalizeGame(state, 'No active players remain.');
  return true;
}

function chargePlayer(
  state: GameState,
  debtorId: string,
  creditorId: string | null,
  amount: number,
  reason: string,
  resumePhase: 'PRE_ROLL' | 'POST_ROLL',
): string {
  if (amount <= 0) return '';
  const debtor = getPlayer(state, debtorId)!;

  if (debtor.cash >= amount) {
    debtor.cash -= amount;
    if (creditorId === null) {
      state.bank = applyNormalBankInflow(state.bank, amount);
      return `${debtor.name} paid €${amount} to Bank (${reason}).`;
    } else {
      const creditor = getPlayer(state, creditorId)!;
      creditor.cash += amount;
      return `${debtor.name} paid €${amount} to ${creditor.name} (${reason}).`;
    }
  }

  state.pendingDebts.push({
    debtorId,
    creditorId,
    amount,
    reason,
    resumePhase,
  });
  state.phase = 'DEBT_RESOLUTION';
  const targetName = creditorId ? (getPlayer(state, creditorId)?.name ?? 'player') : 'Bank';
  return `${debtor.name} owes €${amount} to ${targetName} (${reason}) and entered Debt Rescue.`;
}

function payPlayerFromBank(state: GameState, playerId: string, requestedAmount: number): number {
  const player = getPlayer(state, playerId)!;
  const result = applyBankOutflow(state.bank, requestedAmount);
  state.bank = result.bank;
  player.cash += result.actualPaid;
  return result.actualPaid;
}

function sendPlayerToJail(state: GameState, player: PlayerState): void {
  player.position = findJailTileId(state);
  player.inJail = true;
  player.jailTurns = 0;
  state.consecutiveDoubles = 0;
  state.canRollAgain = false;
  state.phase = 'POST_ROLL';
}

function drawCard(
  state: GameState,
  deckName: 'chance' | 'communityChest',
): CardConfig {
  const deckIds = deckName === 'chance' ? state.chanceDeck : state.communityChestDeck;
  const cardList =
    deckName === 'chance' ? state.config.cards.chance : state.config.cards.communityChest;

  const cardId = deckIds.shift();
  if (!cardId) {
    throw new Error(`Card deck ${deckName} is empty.`);
  }
  const card = cardList.find((c) => c.id === cardId);
  if (!card) {
    throw new Error(`Card ${cardId} not found in ${deckName} config.`);
  }

  // Keep Get Out of Jail Free out of the deck until used; cycle all other cards to bottom
  if (card.effect.type !== 'get_out_of_jail_free') {
    deckIds.push(cardId);
  }

  state.lastDrawnCard = { deck: deckName, card };
  return card;
}

function resolveLanding(
  state: GameState,
  player: PlayerState,
  diceTotal: number,
  rentOverrides?: RentOverrides,
): string[] {
  const notes: string[] = [];
  const tile = getTile(state, player.position);

  switch (tile.type) {
    case 'go':
    case 'jail':
    case 'free_parking': {
      state.phase = state.pendingDebts.length > 0 ? 'DEBT_RESOLUTION' : 'POST_ROLL';
      return notes;
    }

    case 'go_to_jail': {
      sendPlayerToJail(state, player);
      notes.push(`${player.name} landed on Go To Jail and was sent to Jail.`);
      return notes;
    }

    case 'tax': {
      const msg = chargePlayer(
        state,
        player.id,
        null,
        tile.taxAmount,
        tile.name,
        'POST_ROLL',
      );
      notes.push(msg);
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'street':
    case 'station':
    case 'utility': {
      const prop = state.properties[tile.id];
      if (!prop.ownerId) {
        if (state.pendingDebts.length === 0) {
          state.phase = 'AWAITING_BUY_DECISION';
        }
        notes.push(`${player.name} landed on unowned ${tile.name} (€${tile.price}).`);
        return notes;
      }

      if (prop.ownerId === player.id) {
        state.phase = state.pendingDebts.length > 0 ? 'DEBT_RESOLUTION' : 'POST_ROLL';
        notes.push(`${player.name} landed on their own property ${tile.name}.`);
        return notes;
      }

      const owner = getPlayer(state, prop.ownerId);
      if (!owner || owner.isBankrupt) {
        state.phase = state.pendingDebts.length > 0 ? 'DEBT_RESOLUTION' : 'POST_ROLL';
        return notes;
      }

      const rent = calculateRent(state, tile.id, diceTotal, rentOverrides);
      const msg = chargePlayer(
        state,
        player.id,
        owner.id,
        rent,
        `Rent at ${tile.name}`,
        'POST_ROLL',
      );
      notes.push(msg);
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'chance':
    case 'community_chest': {
      const deckName = tile.type === 'chance' ? 'chance' : 'communityChest';
      const card = drawCard(state, deckName);
      notes.push(`${player.name} drew ${tile.name}: "${card.text}"`);
      const effectNotes = resolveCardEffect(state, player, card, diceTotal);
      notes.push(...effectNotes);
      return notes;
    }
  }
}

function resolveCardEffect(
  state: GameState,
  player: PlayerState,
  card: CardConfig,
  diceTotal: number,
): string[] {
  const notes: string[] = [];
  const totalTiles = state.config.board.tiles.length;
  const effect = card.effect;

  switch (effect.type) {
    case 'collect': {
      const paid = payPlayerFromBank(state, player.id, effect.amount);
      notes.push(`${player.name} collected €${paid} from Bank.`);
      state.phase = state.pendingDebts.length > 0 ? 'DEBT_RESOLUTION' : 'POST_ROLL';
      return notes;
    }

    case 'pay': {
      const msg = chargePlayer(state, player.id, null, effect.amount, card.text, 'POST_ROLL');
      notes.push(msg);
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'go_to_jail': {
      sendPlayerToJail(state, player);
      return notes;
    }

    case 'get_out_of_jail_free': {
      player.getOutOfJailCards += 1;
      state.phase = state.pendingDebts.length > 0 ? 'DEBT_RESOLUTION' : 'POST_ROLL';
      return notes;
    }

    case 'repairs': {
      const { houses, hotels } = countPlayerBuildings(state, player.id);
      const total = houses * effect.perHouse + hotels * effect.perHotel;
      if (total > 0) {
        const msg = chargePlayer(state, player.id, null, total, 'Property repairs', 'POST_ROLL');
        notes.push(msg);
      } else {
        notes.push(`${player.name} owns no buildings and pays €0.`);
      }
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'pay_each_player': {
      for (const other of state.players) {
        if (other.id === player.id || other.isBankrupt) continue;
        const msg = chargePlayer(
          state,
          player.id,
          other.id,
          effect.amount,
          card.text,
          'POST_ROLL',
        );
        notes.push(msg);
      }
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'collect_from_each_player': {
      for (const other of state.players) {
        if (other.id === player.id || other.isBankrupt) continue;
        const msg = chargePlayer(
          state,
          other.id,
          player.id,
          effect.amount,
          card.text,
          'POST_ROLL',
        );
        notes.push(msg);
      }
      if (state.pendingDebts.length === 0) {
        state.phase = 'POST_ROLL';
      }
      return notes;
    }

    case 'move_to': {
      const passedGo =
        effect.collectGoIfPassed &&
        (effect.targetTileId <= player.position || effect.targetTileId === 0);
      player.position = effect.targetTileId;
      if (passedGo) {
        const paid = payPlayerFromBank(state, player.id, state.config.bank.goSalary);
        notes.push(`${player.name} passed/reached GO and collected €${paid}.`);
      }
      notes.push(...resolveLanding(state, player, diceTotal));
      return notes;
    }

    case 'move_relative': {
      const rawNext = player.position + effect.offset;
      const nextPos = ((rawNext % totalTiles) + totalTiles) % totalTiles;
      if (effect.offset > 0 && rawNext >= totalTiles) {
        const paid = payPlayerFromBank(state, player.id, state.config.bank.goSalary);
        notes.push(`${player.name} passed GO and collected €${paid}.`);
      }
      player.position = nextPos;
      notes.push(...resolveLanding(state, player, diceTotal));
      return notes;
    }

    case 'nearest_station': {
      const { tileId, passedGo } = findNearestTileOfType(state, player.position, 'station');
      player.position = tileId;
      if (passedGo) {
        const paid = payPlayerFromBank(state, player.id, state.config.bank.goSalary);
        notes.push(`${player.name} passed GO and collected €${paid}.`);
      }
      notes.push(
        ...resolveLanding(state, player, diceTotal, {
          stationMultiplier: effect.rentMultiplier ?? 1,
        }),
      );
      return notes;
    }

    case 'nearest_utility': {
      const { tileId, passedGo } = findNearestTileOfType(state, player.position, 'utility');
      player.position = tileId;
      if (passedGo) {
        const paid = payPlayerFromBank(state, player.id, state.config.bank.goSalary);
        notes.push(`${player.name} passed GO and collected €${paid}.`);
      }
      const [extraDice, nextRng] = rollTwoDice(state.rngState);
      state.rngState = nextRng;
      const utilityRoll = extraDice[0] + extraDice[1];
      notes.push(
        ...resolveLanding(state, player, utilityRoll, {
          utilityDiceMultiplierOverride: effect.rentMultiplierOverride,
        }),
      );
      return notes;
    }
  }
}

function recordOutcome(
  state: GameState,
  prevSharePrice: number,
  actorId: string | null,
  message: string,
  reasonLabel: string,
): void {
  const nextSharePrice = calculateSharePrice(state);
  const marketDelta = nextSharePrice - prevSharePrice;
  state.stepCount += 1;

  state.activityLog.push({
    id: state.stepCount,
    round: state.round,
    playerId: actorId,
    message,
    marketDelta,
    sharePriceAfter: nextSharePrice,
  });

  if (Math.abs(marketDelta) > 1e-9) {
    state.stockHistory.push({
      step: state.stepCount,
      round: state.round,
      price: nextSharePrice,
      reason: reasonLabel,
    });
  }
}

export function applyAction(
  prevState: GameState,
  action: GameAction,
  options?: ActionOptions,
): ActionResult {
  if (prevState.phase === 'GAME_OVER') {
    return { ok: false, error: 'The game is already over.' };
  }

  const prevSharePrice = calculateSharePrice(prevState);
  const state = cloneState(prevState);

  if (action.type === 'CHECK_TIME_LIMIT') {
    const ended = checkTimeTrigger(state, action.nowMs);
    if (ended) {
      recordOutcome(state, prevSharePrice, null, state.gameOverReason!, 'Time limit');
    }
    return { ok: true, state };
  }

  if (options?.nowMs !== undefined && checkTimeTrigger(state, options.nowMs)) {
    recordOutcome(state, prevSharePrice, null, state.gameOverReason!, 'Time limit');
    return { ok: true, state };
  }

  switch (action.type) {
    case 'ROLL_DICE': {
      if (!isPlayersTurn(state, action.playerId)) {
        return { ok: false, error: 'It is not your turn.' };
      }
      const canRollNow =
        state.phase === 'PRE_ROLL' || (state.phase === 'POST_ROLL' && state.canRollAgain);
      if (!canRollNow) {
        return { ok: false, error: 'You cannot roll the dice right now.' };
      }

      const player = getPlayer(state, action.playerId)!;
      state.purchasedTileIdThisTurn = null;
      state.lastDrawnCard = null;

      let dice: [number, number];
      if (options?.forcedDice) {
        const [d1, d2] = options.forcedDice;
        if (
          !Number.isInteger(d1) ||
          !Number.isInteger(d2) ||
          d1 < 1 ||
          d1 > 6 ||
          d2 < 1 ||
          d2 > 6
        ) {
          return { ok: false, error: 'Forced dice values must be integers between 1 and 6.' };
        }
        dice = [d1, d2];
      } else {
        const [rolled, nextRng] = rollTwoDice(state.rngState);
        dice = rolled;
        state.rngState = nextRng;
      }

      const [d1, d2] = dice;
      const diceTotal = d1 + d2;
      const isDoubles = d1 === d2;
      state.lastDice = dice;
      state.canRollAgain = false;

      const notes: string[] = [];

      if (player.inJail) {
        if (isDoubles) {
          player.inJail = false;
          player.jailTurns = 0;
          notes.push(`${player.name} rolled doubles (${d1}+${d2}) and escaped Jail!`);
        } else {
          player.jailTurns += 1;
          if (player.jailTurns < 3) {
            state.phase = 'POST_ROLL';
            notes.push(
              `${player.name} rolled ${d1}+${d2} in Jail (attempt ${player.jailTurns}/3).`,
            );
            recordOutcome(state, prevSharePrice, player.id, notes.join(' '), 'Jail roll');
            return { ok: true, state };
          }
          // 3rd failed roll: mandatory fine, then move
          player.inJail = false;
          player.jailTurns = 0;
          const fineMsg = chargePlayer(
            state,
            player.id,
            null,
            state.config.bank.jailFine,
            'Mandatory 3rd-turn Jail fine',
            'POST_ROLL',
          );
          notes.push(`${player.name} rolled ${d1}+${d2} on turn 3 in Jail. ${fineMsg}`);
        }
      } else if (isDoubles) {
        state.consecutiveDoubles += 1;
        if (state.consecutiveDoubles >= 3) {
          sendPlayerToJail(state, player);
          notes.push(
            `${player.name} rolled 3 consecutive doubles (${d1}+${d2}) and went straight to Jail!`,
          );
          recordOutcome(state, prevSharePrice, player.id, notes.join(' '), '3x doubles to Jail');
          return { ok: true, state };
        }
        state.canRollAgain = true;
        notes.push(`${player.name} rolled doubles (${d1}+${d2} = ${diceTotal}).`);
      } else {
        state.consecutiveDoubles = 0;
        notes.push(`${player.name} rolled ${d1}+${d2} = ${diceTotal}.`);
      }

      const totalTiles = state.config.board.tiles.length;
      const rawNextPos = player.position + diceTotal;
      const passedGo = rawNextPos >= totalTiles;
      player.position = rawNextPos % totalTiles;

      if (passedGo) {
        const goPaid = payPlayerFromBank(state, player.id, state.config.bank.goSalary);
        notes.push(`Passed GO (+€${goPaid}).`);
      }

      const landingNotes = resolveLanding(state, player, diceTotal);
      notes.push(...landingNotes);

      recordOutcome(state, prevSharePrice, player.id, notes.join(' '), `Roll ${d1}+${d2}`);
      return { ok: true, state };
    }

    case 'PAY_JAIL_FINE': {
      if (!isPlayersTurn(state, action.playerId) || state.phase !== 'PRE_ROLL') {
        return { ok: false, error: 'You can only pay the Jail fine at the start of your turn.' };
      }
      const player = getPlayer(state, action.playerId)!;
      if (!player.inJail) {
        return { ok: false, error: 'You are not in Jail.' };
      }
      const fine = state.config.bank.jailFine;
      if (player.cash < fine) {
        return { ok: false, error: `Insufficient cash to pay €${fine} Jail fine.` };
      }
      player.cash -= fine;
      state.bank = applyNormalBankInflow(state.bank, fine);
      player.inJail = false;
      player.jailTurns = 0;
      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} paid €${fine} to leave Jail.`,
        'Jail fine',
      );
      return { ok: true, state };
    }

    case 'USE_JAIL_CARD': {
      if (!isPlayersTurn(state, action.playerId) || state.phase !== 'PRE_ROLL') {
        return { ok: false, error: 'You can only use a Get Out of Jail Free card before rolling.' };
      }
      const player = getPlayer(state, action.playerId)!;
      if (!player.inJail) {
        return { ok: false, error: 'You are not in Jail.' };
      }
      if (player.getOutOfJailCards <= 0) {
        return { ok: false, error: 'You do not have a Get Out of Jail Free card.' };
      }
      player.getOutOfJailCards -= 1;
      player.inJail = false;
      player.jailTurns = 0;
      // Return card to a deck that has a missing GOOJF card
      const chanceCard = state.config.cards.chance.find(
        (c) => c.effect.type === 'get_out_of_jail_free' && !state.chanceDeck.includes(c.id),
      );
      if (chanceCard) {
        state.chanceDeck.push(chanceCard.id);
      } else {
        const chestCard = state.config.cards.communityChest.find(
          (c) =>
            c.effect.type === 'get_out_of_jail_free' &&
            !state.communityChestDeck.includes(c.id),
        );
        if (chestCard) {
          state.communityChestDeck.push(chestCard.id);
        }
      }
      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} used a Get Out of Jail Free card.`,
        'Jail card',
      );
      return { ok: true, state };
    }

    case 'BUY_PROPERTY': {
      if (!isPlayersTurn(state, action.playerId) || state.phase !== 'AWAITING_BUY_DECISION') {
        return { ok: false, error: 'No property purchase is pending.' };
      }
      const player = getPlayer(state, action.playerId)!;
      const tile = getTile(state, player.position);
      if (!isOwnableTile(tile)) {
        return { ok: false, error: 'Current tile cannot be purchased.' };
      }
      const prop = state.properties[tile.id];
      if (!prop || prop.ownerId !== null) {
        return { ok: false, error: 'Property is already owned.' };
      }
      if (player.cash < tile.price) {
        return {
          ok: false,
          error: `Insufficient cash: need €${tile.price}, have €${player.cash}.`,
        };
      }

      player.cash -= tile.price;
      state.bank = applyNormalBankInflow(state.bank, tile.price);
      prop.ownerId = player.id;
      state.purchasedTileIdThisTurn = tile.id;
      state.phase = 'POST_ROLL';

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} bought ${tile.name} for €${tile.price}.`,
        `Bought ${tile.name}`,
      );
      return { ok: true, state };
    }

    case 'DECLINE_PROPERTY': {
      if (!isPlayersTurn(state, action.playerId) || state.phase !== 'AWAITING_BUY_DECISION') {
        return { ok: false, error: 'No property purchase is pending.' };
      }
      const player = getPlayer(state, action.playerId)!;
      const tile = getTile(state, player.position);
      state.phase = 'POST_ROLL';
      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} passed on buying ${tile.name}.`,
        'Declined property',
      );
      return { ok: true, state };
    }

    case 'UPGRADE_TILE': {
      const quote = getUpgradeQuote(state, action.playerId, action.tileId, action.targetLevel);
      if (!quote.ok) {
        return { ok: false, error: quote.error };
      }
      const player = getPlayer(state, action.playerId)!;
      const tile = getTile(state, action.tileId);
      const prop = state.properties[action.tileId];

      player.cash -= quote.cost;
      state.bank = applyNormalBankInflow(state.bank, quote.cost);
      state.bank.housesAvailable += quote.housesBankDelta;
      state.bank.hotelsAvailable += quote.hotelsBankDelta;
      prop.buildings = quote.toLevel;

      const label = quote.toLevel === 5 ? 'Hotel (Lv 5)' : `Lv ${quote.toLevel}`;
      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} upgraded ${tile.name} from Lv ${quote.fromLevel} to ${label} for €${quote.cost}.`,
        `Upgraded ${tile.name}`,
      );
      return { ok: true, state };
    }

    case 'SELL_BUILDING': {
      const quote = getDowngradeQuote(state, action.playerId, action.tileId, action.targetLevel);
      if (!quote.ok) {
        return { ok: false, error: quote.error };
      }
      const player = getPlayer(state, action.playerId)!;
      const tile = getTile(state, action.tileId);
      const prop = state.properties[action.tileId];

      const actualPaid = payPlayerFromBank(state, player.id, quote.refund);
      state.bank.housesAvailable += quote.housesBankDelta;
      state.bank.hotelsAvailable += quote.hotelsBankDelta;
      prop.buildings = quote.toLevel;

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} sold buildings on ${tile.name} (Lv ${quote.fromLevel} → Lv ${quote.toLevel}) for €${actualPaid}.`,
        `Sold buildings on ${tile.name}`,
      );
      return { ok: true, state };
    }

    case 'SELL_DEED_TO_BANK': {
      const quote = getDeedBuybackQuote(state, action.playerId, action.tileId);
      if (!quote.ok) {
        return { ok: false, error: quote.error };
      }
      const player = getPlayer(state, action.playerId)!;
      const tile = getTile(state, action.tileId);
      const prop = state.properties[action.tileId];

      const actualPaid = payPlayerFromBank(state, player.id, quote.payout);
      prop.ownerId = null;
      prop.buildings = 0;

      // Cancel any pending trade offers referencing this tile
      state.pendingTrades = state.pendingTrades.filter(
        (t) => !t.offerTileIds.includes(action.tileId) && !t.requestTileIds.includes(action.tileId),
      );

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} sold ${tile.name} deed back to Bank for €${actualPaid}.`,
        `Sold ${tile.name} deed`,
      );
      return { ok: true, state };
    }

    case 'BUY_SHARES': {
      if (
        !isPlayersTurn(state, action.playerId) ||
        (state.phase !== 'PRE_ROLL' && state.phase !== 'POST_ROLL')
      ) {
        return { ok: false, error: 'You can only buy shares on your turn.' };
      }
      if (!Number.isInteger(action.euroAmount) || action.euroAmount <= 0) {
        return { ok: false, error: 'Investment amount must be a positive integer Euro amount.' };
      }
      const player = getPlayer(state, action.playerId)!;
      if (player.cash < action.euroAmount) {
        return {
          ok: false,
          error: `Insufficient cash: need €${action.euroAmount}, have €${player.cash}.`,
        };
      }
      const sharePrice = calculateSharePrice(state);
      if (sharePrice <= 0) {
        return { ok: false, error: 'Stock trading is paused because Market Backing Pool is €0.' };
      }

      const newShares = action.euroAmount / sharePrice;
      player.cash -= action.euroAmount;
      state.bank.marketBackingPool += action.euroAmount;
      player.shares += newShares;

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} invested €${action.euroAmount} for ${newShares.toFixed(2)} shares at €${sharePrice.toFixed(2)}/share.`,
        'Bought shares',
      );
      return { ok: true, state };
    }

    case 'SELL_SHARES': {
      if (!isOwnTurnOrDebtSelf(state, action.playerId)) {
        return {
          ok: false,
          error: 'You can only sell shares on your turn or during debt resolution.',
        };
      }
      const player = getPlayer(state, action.playerId)!;
      if (player.shares <= 0) {
        return { ok: false, error: 'You have no shares to sell.' };
      }

      const sharesToSell = action.sellAll ? player.shares : (action.shares ?? 0);
      if (!Number.isFinite(sharesToSell) || sharesToSell <= 0) {
        return { ok: false, error: 'Shares to sell must be greater than 0.' };
      }
      if (sharesToSell > player.shares + 1e-9) {
        return {
          ok: false,
          error: `Cannot sell ${sharesToSell.toFixed(2)} shares; you only hold ${player.shares.toFixed(2)}.`,
        };
      }

      const clampedShares = action.sellAll
        ? player.shares
        : Math.min(sharesToSell, player.shares);
      const sharePrice = calculateSharePrice(state);
      const payout = Math.floor(clampedShares * sharePrice);

      // Guaranteed by solvency invariant: payout <= state.bank.marketBackingPool
      state.bank.marketBackingPool -= payout;
      player.cash += payout;
      player.shares = action.sellAll ? 0 : Math.max(0, player.shares - clampedShares);
      if (player.shares < 1e-12) {
        player.shares = 0;
      }

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} sold ${clampedShares.toFixed(2)} shares for €${payout}.`,
        'Sold shares',
      );
      return { ok: true, state };
    }

    case 'TAKE_BANK_LOAN': {
      if (!isOwnTurnOrDebtSelf(state, action.playerId)) {
        return {
          ok: false,
          error: 'You can only borrow from the Bank on your turn or during debt resolution.',
        };
      }
      if (!Number.isInteger(action.principal) || action.principal <= 0) {
        return { ok: false, error: 'Loan principal must be a positive integer Euro amount.' };
      }
      const player = getPlayer(state, action.playerId)!;
      const availableCredit = calculateAvailableCredit(state, player.id);
      const maxBorrowable = Math.min(availableCredit, state.bank.operatingReserve);

      if (action.principal > maxBorrowable) {
        return {
          ok: false,
          error: `Cannot borrow €${action.principal}. Maximum available now is €${maxBorrowable} (credit: €${availableCredit}, Bank Operating Reserve: €${state.bank.operatingReserve}).`,
        };
      }

      const interestRate = state.config.bank.loans.bankLoanInterestRate;
      const interestFee = Math.ceil(action.principal * interestRate);

      // 100% from operatingReserve (never marketBackingPool)
      state.bank.operatingReserve -= action.principal;
      player.cash += action.principal;
      player.bankPrincipalOwed += action.principal;
      player.bankInterestOwed += interestFee;

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} borrowed €${action.principal} from Bank (+€${interestFee} flat interest).`,
        'Bank loan taken',
      );
      return { ok: true, state };
    }

    case 'REPAY_BANK_LOAN': {
      if (
        !isPlayersTurn(state, action.playerId) ||
        (state.phase !== 'PRE_ROLL' && state.phase !== 'POST_ROLL')
      ) {
        return { ok: false, error: 'You can only repay Bank loans on your turn.' };
      }
      if (!Number.isInteger(action.amount) || action.amount <= 0) {
        return { ok: false, error: 'Repayment amount must be a positive integer.' };
      }
      const player = getPlayer(state, action.playerId)!;
      const totalOwed = player.bankPrincipalOwed + player.bankInterestOwed;
      if (totalOwed <= 0) {
        return { ok: false, error: 'You have no Bank debt to repay.' };
      }
      if (action.amount > totalOwed) {
        return {
          ok: false,
          error: `Repayment €${action.amount} exceeds total Bank debt of €${totalOwed}.`,
        };
      }
      if (player.cash < action.amount) {
        return {
          ok: false,
          error: `Insufficient cash: need €${action.amount}, have €${player.cash}.`,
        };
      }

      // Pay interest first (50/50 split), then principal (100% operatingReserve, 0% marketBackingPool)
      const interestPaid = Math.min(action.amount, player.bankInterestOwed);
      const principalPaid = action.amount - interestPaid;

      player.cash -= action.amount;
      player.bankInterestOwed -= interestPaid;
      player.bankPrincipalOwed -= principalPaid;

      if (interestPaid > 0) {
        state.bank = applyNormalBankInflow(state.bank, interestPaid);
      }
      if (principalPaid > 0) {
        state.bank.operatingReserve += principalPaid;
      }

      recordOutcome(
        state,
        prevSharePrice,
        player.id,
        `${player.name} repaid €${action.amount} to Bank (€${interestPaid} interest, €${principalPaid} principal).`,
        interestPaid > 0 ? 'Bank loan interest repaid' : 'Bank loan principal repaid',
      );
      return { ok: true, state };
    }

    case 'OFFER_P2P_LOAN': {
      if (action.lenderId === action.borrowerId) {
        return { ok: false, error: 'You cannot lend money to yourself.' };
      }
      if (!Number.isInteger(action.amount) || action.amount <= 0) {
        return { ok: false, error: 'P2P loan amount must be a positive integer.' };
      }
      const lender = getPlayer(state, action.lenderId);
      const borrower = getPlayer(state, action.borrowerId);
      if (!lender || !borrower || lender.isBankrupt || borrower.isBankrupt) {
        return { ok: false, error: 'Both lender and borrower must be active players.' };
      }
      if (lender.cash < action.amount) {
        return {
          ok: false,
          error: `${lender.name} only has €${lender.cash} cash available to lend.`,
        };
      }

      const offerId = `p2p-offer-${state.nextIdCounter++}`;
      state.pendingP2POffers.push({
        id: offerId,
        lenderId: lender.id,
        borrowerId: borrower.id,
        amount: action.amount,
      });

      recordOutcome(
        state,
        prevSharePrice,
        lender.id,
        `${lender.name} offered a €${action.amount} (0% interest) P2P loan to ${borrower.name}.`,
        'P2P loan offered',
      );
      return { ok: true, state };
    }

    case 'RESPOND_P2P_LOAN': {
      const idx = state.pendingP2POffers.findIndex((o) => o.id === action.offerId);
      if (idx === -1) {
        return { ok: false, error: 'P2P loan offer not found.' };
      }
      const offer = state.pendingP2POffers[idx];
      if (offer.borrowerId !== action.playerId) {
        return { ok: false, error: 'Only the borrower can accept or decline this P2P loan offer.' };
      }

      state.pendingP2POffers.splice(idx, 1);

      const lender = getPlayer(state, offer.lenderId)!;
      const borrower = getPlayer(state, offer.borrowerId)!;

      if (!action.accept) {
        recordOutcome(
          state,
          prevSharePrice,
          borrower.id,
          `${borrower.name} declined ${lender.name}'s €${offer.amount} P2P loan offer.`,
          'P2P loan declined',
        );
        return { ok: true, state };
      }

      if (lender.isBankrupt || borrower.isBankrupt) {
        return { ok: false, error: 'Cannot complete P2P loan for a bankrupt player.' };
      }
      if (lender.cash < offer.amount) {
        return {
          ok: false,
          error: `${lender.name} no longer has €${offer.amount} cash to fund this loan.`,
        };
      }

      lender.cash -= offer.amount;
      borrower.cash += offer.amount;

      const loanId = `p2p-loan-${state.nextIdCounter++}`;
      state.p2pLoans.push({
        id: loanId,
        lenderId: lender.id,
        borrowerId: borrower.id,
        remainingAmount: offer.amount,
      });

      recordOutcome(
        state,
        prevSharePrice,
        borrower.id,
        `${borrower.name} accepted a €${offer.amount} (0%) P2P loan from ${lender.name}.`,
        'P2P loan accepted',
      );
      return { ok: true, state };
    }

    case 'REPAY_P2P_LOAN': {
      if (
        !isPlayersTurn(state, action.playerId) ||
        (state.phase !== 'PRE_ROLL' && state.phase !== 'POST_ROLL')
      ) {
        return { ok: false, error: 'You can only repay P2P loans on your turn.' };
      }
      if (!Number.isInteger(action.amount) || action.amount <= 0) {
        return { ok: false, error: 'Repayment amount must be a positive integer.' };
      }
      const loanIdx = state.p2pLoans.findIndex((l) => l.id === action.loanId);
      if (loanIdx === -1) {
        return { ok: false, error: 'P2P loan not found.' };
      }
      const loan = state.p2pLoans[loanIdx];
      if (loan.borrowerId !== action.playerId) {
        return { ok: false, error: 'Only the borrower can repay this P2P loan.' };
      }
      if (action.amount > loan.remainingAmount) {
        return {
          ok: false,
          error: `Repayment €${action.amount} exceeds remaining P2P balance of €${loan.remainingAmount}.`,
        };
      }

      const borrower = getPlayer(state, loan.borrowerId)!;
      const lender = getPlayer(state, loan.lenderId)!;
      if (borrower.cash < action.amount) {
        return {
          ok: false,
          error: `Insufficient cash: need €${action.amount}, have €${borrower.cash}.`,
        };
      }

      borrower.cash -= action.amount;
      lender.cash += action.amount;
      loan.remainingAmount -= action.amount;
      if (loan.remainingAmount === 0) {
        state.p2pLoans.splice(loanIdx, 1);
      }

      recordOutcome(
        state,
        prevSharePrice,
        borrower.id,
        `${borrower.name} repaid €${action.amount} to ${lender.name} (P2P loan).`,
        'P2P loan repaid',
      );
      return { ok: true, state };
    }

    case 'OFFER_TRADE': {
      if (action.fromPlayerId === action.toPlayerId) {
        return { ok: false, error: 'Cannot trade with yourself.' };
      }
      const fromPlayer = getPlayer(state, action.fromPlayerId);
      const toPlayer = getPlayer(state, action.toPlayerId);
      if (!fromPlayer || !toPlayer || fromPlayer.isBankrupt || toPlayer.isBankrupt) {
        return { ok: false, error: 'Both trade participants must be active players.' };
      }
      if (
        !Number.isInteger(action.offerCash) ||
        action.offerCash < 0 ||
        !Number.isInteger(action.requestCash) ||
        action.requestCash < 0
      ) {
        return { ok: false, error: 'Trade cash amounts must be non-negative integers.' };
      }
      const offerJailCards = action.offerJailCards ?? 0;
      const requestJailCards = action.requestJailCards ?? 0;
      if (
        !Number.isInteger(offerJailCards) ||
        offerJailCards < 0 ||
        !Number.isInteger(requestJailCards) ||
        requestJailCards < 0
      ) {
        return { ok: false, error: 'Jail card counts must be non-negative integers.' };
      }
      if (fromPlayer.cash < action.offerCash) {
        return { ok: false, error: `${fromPlayer.name} does not have €${action.offerCash} cash.` };
      }
      if (fromPlayer.getOutOfJailCards < offerJailCards) {
        return { ok: false, error: `${fromPlayer.name} does not have enough Get Out of Jail Free cards.` };
      }

      const uniqueOfferTiles = [...new Set(action.offerTileIds)];
      const uniqueRequestTiles = [...new Set(action.requestTileIds)];

      for (const tid of uniqueOfferTiles) {
        const prop = state.properties[tid];
        if (!prop || prop.ownerId !== fromPlayer.id) {
          return { ok: false, error: `${fromPlayer.name} does not own tile #${tid}.` };
        }
        if (prop.buildings > 0) {
          return { ok: false, error: `Sell buildings on tile #${tid} before trading it.` };
        }
      }
      for (const tid of uniqueRequestTiles) {
        const prop = state.properties[tid];
        if (!prop || prop.ownerId !== toPlayer.id) {
          return { ok: false, error: `${toPlayer.name} does not own tile #${tid}.` };
        }
        if (prop.buildings > 0) {
          return { ok: false, error: `Tile #${tid} has buildings and cannot be traded.` };
        }
      }

      const tradeId = `trade-${state.nextIdCounter++}`;
      state.pendingTrades.push({
        id: tradeId,
        fromPlayerId: fromPlayer.id,
        toPlayerId: toPlayer.id,
        offerCash: action.offerCash,
        requestCash: action.requestCash,
        offerTileIds: uniqueOfferTiles,
        requestTileIds: uniqueRequestTiles,
        offerJailCards,
        requestJailCards,
      });

      recordOutcome(
        state,
        prevSharePrice,
        fromPlayer.id,
        `${fromPlayer.name} proposed a trade to ${toPlayer.name}.`,
        'Trade proposed',
      );
      return { ok: true, state };
    }

    case 'RESPOND_TRADE': {
      const idx = state.pendingTrades.findIndex((t) => t.id === action.tradeId);
      if (idx === -1) {
        return { ok: false, error: 'Trade offer not found.' };
      }
      const trade = state.pendingTrades[idx];
      if (trade.toPlayerId !== action.playerId) {
        return { ok: false, error: 'Only the recipient can respond to this trade offer.' };
      }

      state.pendingTrades.splice(idx, 1);

      const fromPlayer = getPlayer(state, trade.fromPlayerId)!;
      const toPlayer = getPlayer(state, trade.toPlayerId)!;

      if (!action.accept) {
        recordOutcome(
          state,
          prevSharePrice,
          toPlayer.id,
          `${toPlayer.name} declined ${fromPlayer.name}'s trade offer.`,
          'Trade declined',
        );
        return { ok: true, state };
      }

      if (fromPlayer.isBankrupt || toPlayer.isBankrupt) {
        return { ok: false, error: 'Cannot execute trade with a bankrupt player.' };
      }
      if (fromPlayer.cash < trade.offerCash || toPlayer.cash < trade.requestCash) {
        return { ok: false, error: 'One of the players no longer has enough cash for this trade.' };
      }
      if (
        fromPlayer.getOutOfJailCards < trade.offerJailCards ||
        toPlayer.getOutOfJailCards < trade.requestJailCards
      ) {
        return { ok: false, error: 'One of the players no longer has enough Jail cards.' };
      }

      for (const tid of trade.offerTileIds) {
        const prop = state.properties[tid];
        if (!prop || prop.ownerId !== fromPlayer.id || prop.buildings > 0) {
          return { ok: false, error: `Tile #${tid} is no longer eligible to trade.` };
        }
      }
      for (const tid of trade.requestTileIds) {
        const prop = state.properties[tid];
        if (!prop || prop.ownerId !== toPlayer.id || prop.buildings > 0) {
          return { ok: false, error: `Tile #${tid} is no longer eligible to trade.` };
        }
      }

      fromPlayer.cash = fromPlayer.cash - trade.offerCash + trade.requestCash;
      toPlayer.cash = toPlayer.cash - trade.requestCash + trade.offerCash;

      fromPlayer.getOutOfJailCards =
        fromPlayer.getOutOfJailCards - trade.offerJailCards + trade.requestJailCards;
      toPlayer.getOutOfJailCards =
        toPlayer.getOutOfJailCards - trade.requestJailCards + trade.offerJailCards;

      for (const tid of trade.offerTileIds) {
        state.properties[tid].ownerId = toPlayer.id;
      }
      for (const tid of trade.requestTileIds) {
        state.properties[tid].ownerId = fromPlayer.id;
      }

      recordOutcome(
        state,
        prevSharePrice,
        toPlayer.id,
        `${toPlayer.name} accepted ${fromPlayer.name}'s trade.`,
        'Trade completed',
      );
      return { ok: true, state };
    }

    case 'PAY_DEBT': {
      if (state.phase !== 'DEBT_RESOLUTION' || state.pendingDebts.length === 0) {
        return { ok: false, error: 'No debt is awaiting resolution.' };
      }
      const debt = state.pendingDebts[0];
      if (debt.debtorId !== action.playerId) {
        return { ok: false, error: 'Another player must resolve their debt first.' };
      }
      const debtor = getPlayer(state, debt.debtorId)!;
      if (debtor.cash < debt.amount) {
        return {
          ok: false,
          error: `Still short by €${debt.amount - debtor.cash}. Liquidate shares, borrow, sell assets, or declare bankruptcy.`,
        };
      }

      debtor.cash -= debt.amount;
      let targetName = 'Bank';
      if (debt.creditorId === null) {
        state.bank = applyNormalBankInflow(state.bank, debt.amount);
      } else {
        const creditor = getPlayer(state, debt.creditorId)!;
        creditor.cash += debt.amount;
        targetName = creditor.name;
      }

      state.pendingDebts.shift();
      if (state.pendingDebts.length === 0) {
        state.phase = debt.resumePhase;
      }

      recordOutcome(
        state,
        prevSharePrice,
        debtor.id,
        `${debtor.name} settled €${debt.amount} debt to ${targetName} (${debt.reason}).`,
        'Debt settled',
      );
      return { ok: true, state };
    }

    case 'DECLARE_BANKRUPTCY': {
      if (state.phase !== 'DEBT_RESOLUTION' || state.pendingDebts.length === 0) {
        return { ok: false, error: 'You can only declare bankruptcy during debt resolution.' };
      }
      const debt = state.pendingDebts[0];
      if (debt.debtorId !== action.playerId) {
        return { ok: false, error: 'Only the active debtor can declare bankruptcy.' };
      }
      const debtor = getPlayer(state, debt.debtorId)!;

      // 1. Liquidate remaining shares into debtor cash (preserving stock solvency & cash conservation)
      if (debtor.shares > 0) {
        const sharePrice = calculateSharePrice(state);
        const sharePayout = Math.floor(debtor.shares * sharePrice);
        state.bank.marketBackingPool -= sharePayout;
        debtor.cash += sharePayout;
        debtor.shares = 0;
      }

      const creditor = debt.creditorId ? getPlayer(state, debt.creditorId) : null;

      // 2. Transfer remaining cash & properties to creditor (or back to Bank)
      if (!creditor) {
        if (debtor.cash > 0) {
          state.bank = applyNormalBankInflow(state.bank, debtor.cash);
          debtor.cash = 0;
        }
        for (const prop of Object.values(state.properties)) {
          if (prop.ownerId === debtor.id) {
            if (prop.buildings >= 1 && prop.buildings <= 4) {
              state.bank.housesAvailable += prop.buildings;
            } else if (prop.buildings === 5) {
              state.bank.hotelsAvailable += 1;
            }
            prop.ownerId = null;
            prop.buildings = 0;
          }
        }
        debtor.getOutOfJailCards = 0;
      } else {
        creditor.cash += debtor.cash;
        debtor.cash = 0;
        creditor.getOutOfJailCards += debtor.getOutOfJailCards;
        debtor.getOutOfJailCards = 0;
        for (const prop of Object.values(state.properties)) {
          if (prop.ownerId === debtor.id) {
            prop.ownerId = creditor.id;
          }
        }
      }

      // 3. Write off all unpaid P2P debts owed BY the bankrupt player (lender absorbs default risk)
      //    If bankrupt player was a lender, transfer receivable to player creditor or write off to Bank.
      state.p2pLoans = state.p2pLoans
        .filter((loan) => loan.borrowerId !== debtor.id)
        .flatMap((loan) => {
          if (loan.lenderId !== debtor.id) return [loan];
          if (!creditor || loan.borrowerId === creditor.id) return [];
          return [{ ...loan, lenderId: creditor.id }];
        });

      // Cancel pending offers involving debtor
      state.pendingP2POffers = state.pendingP2POffers.filter(
        (o) => o.lenderId !== debtor.id && o.borrowerId !== debtor.id,
      );
      state.pendingTrades = state.pendingTrades.filter(
        (t) => t.fromPlayerId !== debtor.id && t.toPlayerId !== debtor.id,
      );

      // Remove debts involving the bankrupt player
      state.pendingDebts = state.pendingDebts.filter(
        (d) => d.debtorId !== debtor.id && d.creditorId !== debtor.id,
      );

      debtor.isBankrupt = true;

      const activePlayers = state.players.filter((p) => !p.isBankrupt);
      const trigger = state.config.rules.endTrigger;

      const bankruptedMessage = `${debtor.name} declared bankruptcy${creditor ? ` to ${creditor.name}` : ' to the Bank'}. Unpaid P2P debts were written off.`;

      if (trigger.type === 'firstBankruptcy') {
        finalizeGame(state, `${debtor.name} went bankrupt (First Bankruptcy trigger).`);
      } else if (activePlayers.length <= 1) {
        const survivor = activePlayers[0];
        finalizeGame(
          state,
          survivor
            ? `${survivor.name} is the last solvent player standing!`
            : 'No solvent players remain.',
        );
      } else if (state.pendingDebts.length === 0) {
        if (isPlayersTurn(state, debtor.id)) {
          advanceTurnToNextPlayer(state);
        } else {
          state.phase = debt.resumePhase;
        }
      }

      recordOutcome(state, prevSharePrice, debtor.id, bankruptedMessage, 'Bankruptcy');
      return { ok: true, state };
    }

    case 'END_TURN': {
      if (!isPlayersTurn(state, action.playerId)) {
        return { ok: false, error: 'It is not your turn.' };
      }
      if (state.phase !== 'POST_ROLL') {
        return { ok: false, error: 'You cannot end your turn yet.' };
      }
      if (state.canRollAgain) {
        return { ok: false, error: 'You rolled doubles and must roll again before ending your turn.' };
      }
      if (state.pendingDebts.length > 0) {
        return { ok: false, error: 'Resolve all pending debts before ending your turn.' };
      }

      const endingPlayer = getPlayer(state, action.playerId)!;
      const endedGame = advanceTurnToNextPlayer(state);
      const nextPlayer = state.players[state.currentPlayerIndex];

      const msg = endedGame
        ? `${endingPlayer.name} ended turn. ${state.gameOverReason}`
        : `${endingPlayer.name} ended turn. Next up: ${nextPlayer.name} (Round ${state.round}).`;

      recordOutcome(state, prevSharePrice, endingPlayer.id, msg, 'End turn');
      return { ok: true, state };
    }
  }
}
