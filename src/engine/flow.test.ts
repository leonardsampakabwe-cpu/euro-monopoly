import { describe, expect, it } from 'vitest';
import { applyAction, playerById, rescueOptions, withoutPlayer, type Game, type Settings } from './index';
import { act, assertInvariants, cash, give, newGame, positionOf, roll, rollOnto, setCash, withState } from './testHelpers';

const offerId = (game: Game) => game.state.offers.at(-1)!.id;

/** Puts a card on top of its deck and lands the current player on that deck. */
function draw(game: Game, cardId: string): Game {
  const deck = cardId.startsWith('ch-') ? 'chance' : 'communityChest';
  const stacked = withState(game, (state) => {
    state.decks[deck] = [cardId, ...state.decks[deck].filter((id) => id !== cardId)];
  });
  return rollOnto(stacked, deck === 'chance' ? 'chance-1' : 'chest-2');
}

/** Puts the current player in jail at the start of their turn. */
const inJail = (game: Game) => withState(game, (state) => {
  Object.assign(playerById(state, state.currentPlayerId), { inJail: true, position: positionOf('jail') });
});

const holdCard = (game: Game, playerId: string) => withState(game, (state) => {
  state.decks.chance = state.decks.chance.filter((id) => id !== 'ch-jail-free');
  playerById(state, playerId).jailCards = ['ch-jail-free'];
});

describe('turns, dice and jail', () => {
  it('makes the player roll once, then passes the turn', () => {
    let game = newGame();
    expect(() => act(game, 'ben', { type: 'rollDice' })).toThrow('right now');
    expect(() => act(game, 'anna', { type: 'endTurn' })).toThrow('still have to roll');
    game = rollOnto(game, 'free-parking');
    expect(() => act(game, 'anna', { type: 'rollDice' })).toThrow('already rolled');
    game = act(game, 'anna', { type: 'endTurn' });
    expect(game.state).toMatchObject({ currentPlayerId: 'ben', turnNumber: 2, round: 1, mustRoll: true });
  });

  it('does not move for doubles but rolls again, and sends three in a row to jail', () => {
    // From Paris every move would pass GO, so money would give it away.
    let game = withState(newGame(), (state) => { playerById(state, 'anna').position = positionOf('paris'); });
    for (const dice of [[2, 2], [5, 5]] as const) {
      game = roll(game, [...dice]);
      expect(playerById(game.state, 'anna')).toMatchObject({ position: positionOf('paris'), cash: 1500, inJail: false });
      expect(game.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, phase: { type: 'turn' }, debts: [] });
      expect(() => act(game, 'anna', { type: 'endTurn' })).toThrow('still have to roll');
    }
    // Only the roll without doubles moves the piece.
    const moved = roll(game, [1, 2]);
    expect(playerById(moved.state, 'anna').position).toBe((positionOf('paris') + 3) % 40);
    expect(moved.state.mustRoll).toBe(false);

    game = roll(game, [3, 3]);
    expect(playerById(game.state, 'anna')).toMatchObject({ inJail: true, position: positionOf('jail') });
    expect(game.state.mustRoll).toBe(false);
  });

  it('opens the jail with doubles on any of the three chances, and moves the player on their next turn', () => {
    const jailed = inJail(newGame(['anna', 'ben']));
    for (const game of [jailed, roll(jailed, [1, 2]), roll(roll(jailed, [1, 2]), [4, 1])]) {
      let out = roll(game, [5, 5]);
      expect(playerById(out.state, 'anna')).toMatchObject({ inJail: false, cash: 1500, position: positionOf('jail') });
      expect(out.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: false, leftJail: true, phase: { type: 'turn' } });
      expect(() => act(out, 'anna', { type: 'rollDice' })).toThrow('already rolled');
      out = act(rollOnto(act(out, 'anna', { type: 'endTurn' }), 'free-parking'), 'ben', { type: 'endTurn' });
      expect(out.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, leftJail: false });
      expect(playerById(roll(out, [4, 6]).state, 'anna').position).toBe(positionOf('free-parking'));
    }
  });

  it('gives three chances to roll doubles in the same turn, then charges the fine', () => {
    let jailed = roll(inJail(newGame()), [1, 2]);
    expect(playerById(jailed.state, 'anna')).toMatchObject({ inJail: true, cash: 1500, position: positionOf('jail') });
    expect(jailed.state).toMatchObject({ currentPlayerId: 'anna', turnNumber: 1, mustRoll: true });
    expect(() => act(jailed, 'anna', { type: 'endTurn' })).toThrow('still have to roll');
    jailed = roll(jailed, [2, 5]);
    expect(playerById(jailed.state, 'anna')).toMatchObject({ inJail: true, cash: 1500 });

    const game = roll(jailed, [1, 3]);
    expect(playerById(game.state, 'anna')).toMatchObject({ inJail: false, cash: 1450, position: positionOf('jail') });
    expect(game.state).toMatchObject({ mustRoll: false, leftJail: true, phase: { type: 'turn' } });
    expect(act(game, 'anna', { type: 'endTurn' }).state.currentPlayerId).toBe('ben');

    const broke = roll(setCash(give(jailed, 'anna', { riga: 0 }), 'anna', 20), [1, 3]);
    expect(broke.state.phase.type).toBe('debt');
    const paid = act(act(broke, 'anna', { type: 'sellDeed', tileId: 'riga' }), 'anna', { type: 'payDebt' });
    expect(playerById(paid.state, 'anna')).toMatchObject({ inJail: false, cash: 0, position: positionOf('jail') });
    expect(paid.state).toMatchObject({ mustRoll: false, phase: { type: 'turn' } });
  });

  it('starts every turn in jail with three chances', () => {
    // Games saved before this rule can still have failed rolls from an earlier turn.
    const saved = withState(rollOnto(newGame(['anna', 'ben']), 'free-parking'), (s) => {
      Object.assign(playerById(s, 'ben'), { inJail: true, failedJailRolls: 2, position: positionOf('jail') });
    });
    const game = roll(act(saved, 'anna', { type: 'endTurn' }), [1, 2]);
    expect(playerById(game.state, 'ben')).toMatchObject({ inJail: true, cash: 1500, failedJailRolls: 1 });
  });

  it('lets a player pay or use a card before any roll in jail, and move on their next turn', () => {
    const jailed = holdCard(inJail(newGame()), 'anna');
    for (const game of [jailed, roll(jailed, [1, 2]), roll(roll(jailed, [1, 2]), [4, 1])]) {
      const paid = act(game, 'anna', { type: 'payJailFine' });
      expect(playerById(paid.state, 'anna')).toMatchObject({ inJail: false, cash: 1450, jailCards: ['ch-jail-free'] });
      const free = act(game, 'anna', { type: 'useJailCard' });
      expect(playerById(free.state, 'anna')).toMatchObject({ inJail: false, cash: 1500, jailCards: [] });
      for (const out of [paid, free]) {
        expect(out.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: false, leftJail: true });
        expect(playerById(out.state, 'anna').position).toBe(positionOf('jail'));
        expect(() => act(out, 'anna', { type: 'rollDice' })).toThrow('already rolled');
        expect(act(out, 'anna', { type: 'endTurn' }).state).toMatchObject({ currentPlayerId: 'ben', leftJail: false });
      }
    }
  });

  it('takes a used card back into its deck, so it works once', () => {
    const used = act(holdCard(inJail(newGame()), 'anna'), 'anna', { type: 'useJailCard' });
    expect(used.state.decks.chance.at(-1)).toBe('ch-jail-free');
    const again = withState(inJail(used), (state) => { state.mustRoll = true; });
    expect(() => act(again, 'anna', { type: 'useJailCard' })).toThrow('do not have a Get Out of Jail Free card');
  });

  it('lets players sell the card for any price, also to someone in jail', () => {
    for (const price of [1, 37, 1500]) {
      let game = roll(holdCard(inJail(newGame()), 'ben'), [1, 2]);
      game = act(game, 'ben', {
        type: 'offerTrade', toId: 'anna',
        give: { cash: 0, tileIds: [], jailCards: 1 }, get: { cash: price, tileIds: [], jailCards: 0 },
      });
      game = act(act(game, 'anna', { type: 'acceptOffer', offerId: offerId(game) }), 'anna', { type: 'useJailCard' });
      expect(playerById(game.state, 'anna')).toMatchObject({ inJail: false, cash: 1500 - price, jailCards: [] });
      expect(playerById(game.state, 'ben')).toMatchObject({ cash: 1500 + price, jailCards: [] });
      assertInvariants(game);
    }
  });
});

describe('rent', () => {
  const rentPaid = (owned: Record<string, number>, tileId: string) =>
    1500 - cash(rollOnto(give(newGame(), 'ben', owned), tileId), 'anna');

  it('charges by level, and doubles only empty streets in a full group', () => {
    expect(rentPaid({ vilnius: 0 }, 'vilnius')).toBe(4);
    expect(rentPaid({ vilnius: 0, riga: 0 }, 'vilnius')).toBe(8);
    expect(rentPaid({ vilnius: 0, riga: 3 }, 'vilnius')).toBe(8);
    expect(rentPaid({ vilnius: 3, riga: 0 }, 'vilnius')).toBe(180);
    expect(rentPaid({ vilnius: 5 }, 'vilnius')).toBe(450);
  });

  it('charges stations by count and utilities by dice', () => {
    expect(rentPaid({ 'north-station': 0 }, 'north-station')).toBe(25);
    expect(rentPaid({ 'north-station': 0, 'east-station': 0, 'west-station': 0 }, 'north-station')).toBe(100);
    expect(rentPaid({ 'water-works': 0 }, 'water-works')).toBe(4 * 3);
    expect(rentPaid({ 'water-works': 0, 'electric-company': 0 }, 'water-works')).toBe(10 * 3);
  });
});

describe('cards and taxes', () => {
  it('splits tax between the two Bank buckets', () => {
    const start = newGame();
    const { bank } = rollOnto(start, 'income-tax').state;
    expect(bank.operatingReserve - start.state.bank.operatingReserve).toBe(100);
    expect(bank.marketBackingPool - start.state.bank.marketBackingPool).toBe(100);
  });

  it('moves the player, paying GO on the way', () => {
    const game = draw(newGame(), 'ch-go');
    expect(playerById(game.state, 'anna')).toMatchObject({ position: 0, cash: 1700 });
    expect(playerById(draw(newGame(), 'ch-back').state, 'anna')).toMatchObject({ position: 4, cash: 1300 });
  });

  it('charges special rent at the nearest station and utility', () => {
    const owned = give(newGame(), 'ben', { 'east-station': 0, 'electric-company': 0 });
    expect(cash(draw(owned, 'ch-station-1'), 'anna')).toBe(1500 - 50);
    const utility = draw(owned, 'ch-utility');
    const [a, b] = utility.state.lastRoll!;
    expect(cash(utility, 'anna')).toBe(1500 - 10 * (a + b));
    // The screen shows both throws: the one that moved the player and the one for the rent.
    expect(utility.state.rolls).toHaveLength(2);
    expect(utility.state.rolls[1]).toEqual([a, b]);
  });

  it('moves money between players and charges repairs', () => {
    const birthday = draw(newGame(), 'cc-birthday');
    expect(['anna', 'ben', 'cleo'].map((id) => cash(birthday, id))).toEqual([1520, 1490, 1490]);
    const chair = draw(newGame(), 'ch-chair');
    expect(['anna', 'ben', 'cleo'].map((id) => cash(chair, id))).toEqual([1400, 1550, 1550]);
    expect(cash(draw(give(newGame(), 'anna', { riga: 3, paris: 5 }), 'ch-repairs'), 'anna')).toBe(1500 - 3 * 25 - 100);
  });

  it('keeps a jail card out of the deck while a player holds it', () => {
    const game = draw(newGame(), 'cc-jail-free');
    expect(playerById(game.state, 'anna').jailCards).toEqual(['cc-jail-free']);
    expect(game.state.decks.communityChest).not.toContain('cc-jail-free');
    assertInvariants(game);
  });
});

describe('auctions', () => {
  const start = () => act(rollOnto(newGame(), 'paris'), 'anna', { type: 'declineProperty' });

  it('goes round the table until one bidder is left, without the player who declined', () => {
    let game = start();
    expect(game.state.phase).toMatchObject({ type: 'auction', bidders: ['ben', 'cleo'] });
    expect(() => act(game, 'anna', { type: 'bid', amount: 1 })).toThrow('not your turn to bid');
    game = act(game, 'ben', { type: 'bid', amount: 10 });
    expect(() => act(game, 'cleo', { type: 'bid', amount: 10 })).toThrow('higher than €10');
    game = act(game, 'cleo', { type: 'bid', amount: 25 });
    expect(game.state.phase).toMatchObject({ bidders: ['ben', 'cleo'] });
    game = act(game, 'ben', { type: 'passBid' });
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', phase: { type: 'turn' } });
    expect(game.state.holdings.paris!.ownerId).toBe('cleo');
    expect(cash(game, 'cleo')).toBe(1475);
  });

  it('leaves the property unowned when everyone passes', () => {
    let game = start();
    for (const id of ['ben', 'cleo']) game = act(game, id, { type: 'passBid' });
    expect(game.state.phase.type).toBe('turn');
    expect(game.state.holdings.paris!.ownerId).toBeNull();
  });

  it('skips players who cannot beat the bid', () => {
    const four = setCash(newGame(['anna', 'ben', 'cleo', 'dan']), 'cleo', 40);
    let game = act(rollOnto(four, 'paris'), 'anna', { type: 'declineProperty' });
    game = act(game, 'ben', { type: 'bid', amount: 40 });
    expect(game.state.phase).toMatchObject({ bidders: ['dan', 'ben'] });
  });

  it('does not happen with two players: the property stays on sale at its full price', () => {
    const twoLeft = withoutPlayer(newGame(), 'cleo', 0);
    for (const two of [newGame(['anna', 'ben']), twoLeft]) {
      let game = act(rollOnto(two, 'paris'), 'anna', { type: 'declineProperty' });
      expect(game.state).toMatchObject({ currentPlayerId: 'anna', phase: { type: 'turn' } });
      expect(game.state.holdings.paris!.ownerId).toBeNull();
      expect(() => act(game, 'ben', { type: 'bid', amount: 1 })).toThrow('not your turn to bid');

      game = rollOnto(act(game, 'anna', { type: 'endTurn' }), 'paris');
      expect(game.state.phase).toEqual({ type: 'buyDecision', tileId: 'paris' });
      expect(cash(act(game, 'ben', { type: 'buyProperty' }), 'ben')).toBe(1500 - 400);
    }
  });
});

describe('trades and player loans', () => {
  it('swaps cash, properties with their buildings, and jail cards', () => {
    let game = withState(give(give(newGame(), 'anna', { riga: 2 }), 'ben', { paris: 0 }), (s) => {
      s.decks.chance = s.decks.chance.filter((id) => id !== 'ch-jail-free');
      playerById(s, 'ben').jailCards = ['ch-jail-free'];
    });
    game = act(game, 'anna', {
      type: 'offerTrade', toId: 'ben',
      give: { cash: 300, tileIds: ['riga'], jailCards: 0 }, get: { cash: 0, tileIds: ['paris'], jailCards: 1 },
    });
    expect(() => act(game, 'cleo', { type: 'acceptOffer', offerId: offerId(game) })).toThrow('no longer open');
    game = act(game, 'ben', { type: 'acceptOffer', offerId: offerId(game) });
    expect(game.state.holdings.riga).toMatchObject({ ownerId: 'ben', level: 2 });
    expect(game.state.holdings.paris!.ownerId).toBe('anna');
    expect([cash(game, 'anna'), cash(game, 'ben')]).toEqual([1200, 1800]);
    expect(playerById(game.state, 'anna').jailCards).toEqual(['ch-jail-free']);
    assertInvariants(game);
  });

  it('checks a deal again when it is accepted', () => {
    let game = act(give(newGame(), 'anna', { riga: 0 }), 'anna', {
      type: 'offerTrade', toId: 'ben',
      give: { cash: 0, tileIds: ['riga'], jailCards: 0 }, get: { cash: 100, tileIds: [], jailCards: 0 },
    });
    game = act(game, 'anna', { type: 'sellDeed', tileId: 'riga' });
    expect(() => act(game, 'ben', { type: 'acceptOffer', offerId: offerId(game) })).toThrow('does not own Riga');
  });

  it('lends without interest and lets the borrower repay in parts', () => {
    let game = act(newGame(), 'anna', {
      type: 'offerLoan', lenderId: 'ben', borrowerId: 'anna', amount: 200, collateralTileId: null,
    });
    game = act(game, 'ben', { type: 'acceptOffer', offerId: offerId(game) });
    const loanId = game.state.p2pLoans[0]!.id;
    game = act(game, 'anna', { type: 'repayPlayer', loanId, amount: 50 });
    expect(game.state.p2pLoans[0]!.remainingAmount).toBe(150);
    game = act(game, 'anna', { type: 'repayPlayer', loanId, amount: 150 });
    expect(game.state.p2pLoans).toEqual([]);
    expect([cash(game, 'anna'), cash(game, 'ben')]).toEqual([1500, 1500]);
  });

  it('lets the borrower repay in the turn of someone else', () => {
    let game = act(newGame(), 'anna', { type: 'offerLoan', lenderId: 'anna', borrowerId: 'ben', amount: 200, collateralTileId: null });
    game = act(game, 'ben', { type: 'acceptOffer', offerId: offerId(game) });
    game = act(game, 'ben', { type: 'repayPlayer', loanId: game.state.p2pLoans[0]!.id, amount: 200 });
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', p2pLoans: [] });
    expect([cash(game, 'anna'), cash(game, 'ben')]).toEqual([1500, 1500]);
  });
});

/** Anna owes Ben €2,000 rent for his hotel in Paris. */
function annaInDebt(annaOwns: Record<string, number>, settings: Partial<Settings> = {}, prepare = (game: Game) => game): Game {
  const game = give(give(newGame(undefined, settings), 'ben', { paris: 5 }), 'anna', annaOwns);
  return rollOnto(prepare(setCash(game, 'anna', 100)), 'paris');
}

function securedLoan(game: Game, lenderId: string, tileId: string): Game {
  const offered = act(game, 'anna', { type: 'offerLoan', lenderId, borrowerId: 'anna', amount: 50, collateralTileId: tileId });
  return act(offered, lenderId, { type: 'acceptOffer', offerId: offerId(offered) });
}

describe('secured player loans', () => {
  it('locks the promised property until the loan is repaid', () => {
    let game = securedLoan(give(newGame(), 'anna', { rome: 0 }), 'cleo', 'rome');
    expect(() => act(game, 'anna', { type: 'sellDeed', tileId: 'rome' })).toThrow('promised to a lender');
    expect(() => act(game, 'anna', {
      type: 'offerTrade', toId: 'ben',
      give: { cash: 0, tileIds: ['rome'], jailCards: 0 }, get: { cash: 1, tileIds: [], jailCards: 0 },
    })).toThrow('promised to a lender');
    expect(() => securedLoan(game, 'ben', 'rome')).toThrow('already promised');
    game = act(game, 'anna', { type: 'repayPlayer', loanId: game.state.p2pLoans[0]!.id, amount: 50 });
    expect(act(game, 'anna', { type: 'sellDeed', tileId: 'rome' }).state.holdings.rome!.ownerId).toBeNull();
  });

  it('gives the property to the lender when the borrower goes bankrupt', () => {
    let game = annaInDebt({ rome: 1, riga: 0 }, {}, (g) => securedLoan(g, 'cleo', 'rome'));
    game = act(game, 'anna', { type: 'declareBankruptcy' });
    expect(game.state.holdings.rome).toMatchObject({ ownerId: 'cleo', level: 0 });
    expect(game.state.holdings.riga!.ownerId).toBe('ben');
    expect(game.state.p2pLoans).toEqual([]);
    assertInvariants(game);
  });
});

describe('debt, rescue options and bankruptcy', () => {
  it('stops the game until the debtor pays', () => {
    let game = annaInDebt({ amsterdam: 5, rome: 5, madrid: 4 });
    expect(game.state.phase.type).toBe('debt');
    expect(game.state.debts[0]).toMatchObject({ debtorId: 'anna', creditorId: 'ben', amount: 2000, reason: 'rent for Paris' });
    expect(() => act(game, 'anna', { type: 'endTurn' })).toThrow('right now');
    expect(() => act(game, 'anna', { type: 'buyShares', amount: 10 })).toThrow('Pay what you owe');
    expect(() => act(act(game, 'anna', { type: 'borrow', amount: 10 }), 'anna', { type: 'repayBank', amount: 10 })).toThrow('Pay what you owe');
    expect(cash(act(game, 'cleo', { type: 'buyShares', amount: 10 }), 'cleo')).toBe(1490);
    expect(() => act(give(game, 'anna', { riga: 0 }), 'anna', { type: 'build', tileId: 'riga', levels: 1 })).toThrow('Pay what you owe');
    expect(act(give(game, 'cleo', { riga: 0 }), 'cleo', { type: 'build', tileId: 'riga', levels: 1 }).state.phase.type).toBe('debt');
    expect(() => act(game, 'anna', { type: 'payDebt' })).toThrow('does not have €2,000');
    expect(() => act(game, 'anna', { type: 'declareBankruptcy' })).toThrow('still raise the money');

    game = act(game, 'anna', { type: 'borrow', amount: 970 });
    for (const [tileId, levels] of [['amsterdam', 5], ['rome', 5]] as const) {
      game = act(game, 'anna', { type: 'sellBuildings', tileId, levels });
    }
    game = act(game, 'anna', { type: 'payDebt' });
    expect(game.state.phase.type).toBe('turn');
    expect(cash(game, 'anna')).toBe(70);
    assertInvariants(game);
  });

  it('lists every way to raise cash, and the total is what they really raise', () => {
    const game = annaInDebt({ riga: 2, sofia: 0, rome: 0 }, {}, (g) =>
      securedLoan(act(g, 'anna', { type: 'buyShares', amount: 60 }), 'cleo', 'rome'));
    const options = rescueOptions(game, 'anna');
    expect(options).toMatchObject({
      owed: 2000, cash: 90, sharesValue: 60, maxBankLoan: 480,
      buildings: [{ tileId: 'riga', levels: 2, value: 50 }],
      deeds: [{ tileId: 'riga', value: 30 }, { tileId: 'sofia', value: 50 }],
      mostCash: 90 + 60 + 480 + 50 + 30 + 50,
    });
    let used = act(game, 'anna', { type: 'sellShares', shares: 'all' });
    used = act(used, 'anna', { type: 'borrow', amount: 480 });
    used = act(used, 'anna', { type: 'sellBuildings', tileId: 'riga', levels: 2 });
    used = act(used, 'anna', { type: 'sellDeed', tileId: 'riga' });
    used = act(used, 'anna', { type: 'sellDeed', tileId: 'sofia' });
    expect(cash(used, 'anna')).toBe(options.mostCash);
  });

  it('only allows deals that bring cash to a player in debt', () => {
    const game = annaInDebt({ riga: 0 });
    const giveAway = { cash: 0, tileIds: ['riga'], jailCards: 0 };
    expect(() => act(game, 'anna', {
      type: 'offerTrade', toId: 'cleo', give: giveAway, get: { cash: 0, tileIds: [], jailCards: 0 },
    })).toThrow('bring in cash');
    expect(() => act(game, 'anna', {
      type: 'offerLoan', lenderId: 'anna', borrowerId: 'cleo', amount: 10, collateralTileId: null,
    })).toThrow('cannot lend');
  });

  it('gives everything to the player who was owed', () => {
    const lend = (lenderId: string, borrowerId: string) => (g: Game) => {
      const offered = act(g, 'anna', { type: 'offerLoan', lenderId, borrowerId, amount: 40, collateralTileId: null });
      const other = lenderId === 'anna' ? borrowerId : lenderId;
      return act(offered, other, { type: 'acceptOffer', offerId: offerId(offered) });
    };
    let game = annaInDebt({ riga: 2 }, {}, (g) => lend('cleo', 'anna')(lend('anna', 'cleo')(lend('anna', 'ben')(g))));
    const benBefore = cash(game, 'ben');
    game = act(game, 'anna', { type: 'declareBankruptcy' });
    // Anna's €60 cash and €50 for her houses.
    expect(cash(game, 'ben') - benBefore).toBe(60 + 50);
    expect(game.state.holdings.riga).toMatchObject({ ownerId: 'ben', level: 0 });
    // Cleo now owes Ben. Ben's own loan and Anna's debt to Cleo are gone.
    expect(game.state.p2pLoans).toMatchObject([{ lenderId: 'ben', borrowerId: 'cleo', remainingAmount: 40 }]);
    expect(game.state).toMatchObject({ currentPlayerId: 'ben', phase: { type: 'turn' } });
    assertInvariants(game);
  });

  it('puts properties back on sale when the Bank was owed', () => {
    let game = rollOnto(setCash(give(newGame(), 'anna', { riga: 0 }), 'anna', 5), 'income-tax');
    game = act(game, 'anna', { type: 'declareBankruptcy' });
    expect(game.state.holdings.riga!.ownerId).toBeNull();
    expect(playerById(game.state, 'anna')).toMatchObject({ bankrupt: true, cash: 0 });
    assertInvariants(game);
  });

  it('continues the turn when another player goes bankrupt', () => {
    const game = draw(setCash(newGame(), 'ben', 3), 'cc-birthday');
    expect(game.state.debts[0]!.debtorId).toBe('ben');
    const after = act(game, 'ben', { type: 'declareBankruptcy' });
    expect(after.state).toMatchObject({ currentPlayerId: 'anna', phase: { type: 'turn' }, debts: [] });
    expect([cash(after, 'anna'), cash(after, 'cleo')]).toEqual([1513, 1490]);
  });
});

describe('removing a player who left', () => {
  const remove = (game: Game, playerId: string) => {
    const next = withoutPlayer(game, playerId, 0);
    assertInvariants(next);
    expect(playerById(next.state, playerId)).toMatchObject({ bankrupt: true, removed: true, cash: 0, shares: 0 });
    return next;
  };
  const annasAuction = (names = ['anna', 'ben', 'cleo', 'dan']) =>
    act(rollOnto(newGame(names), 'paris'), 'anna', { type: 'declineProperty' });

  it('passes the turn on and puts their properties back on sale', () => {
    const game = remove(give(newGame(), 'anna', { riga: 5, rome: 2 }), 'anna');
    expect(game.state).toMatchObject({ currentPlayerId: 'ben', turnNumber: 2, mustRoll: true, phase: { type: 'turn' } });
    expect(game.state.holdings.riga).toMatchObject({ ownerId: null, level: 0 });
    expect(game.state.bank).toMatchObject({ houses: 32, hotels: 12 });
  });

  it('does not disturb the turn of someone else', () => {
    const deciding = rollOnto(newGame(), 'paris');
    const game = remove(deciding, 'cleo');
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', turnNumber: 1, phase: { type: 'buyDecision', tileId: 'paris' } });
    expect(act(game, 'anna', { type: 'buyProperty' }).state.holdings.paris!.ownerId).toBe('anna');
  });

  it('keeps an auction going when a bidder leaves', () => {
    const game = remove(act(annasAuction(), 'ben', { type: 'bid', amount: 50 }), 'cleo');
    expect(game.state.phase).toMatchObject({ type: 'auction', bidders: ['dan', 'ben'], highBid: 50, highBidderId: 'ben' });
    // With Dan out of the bidding as well, Ben wins.
    expect(act(game, 'dan', { type: 'passBid' }).state.holdings.paris!.ownerId).toBe('ben');
  });

  it('starts the auction again when the highest bidder leaves', () => {
    let game = act(annasAuction(), 'ben', { type: 'passBid' });
    game = remove(act(game, 'cleo', { type: 'bid', amount: 900 }), 'cleo');
    expect(game.state.phase).toMatchObject({ type: 'auction', bidders: ['ben', 'dan'], highBid: 0, highBidderId: null });
  });

  it('stops the auction when only two players are left', () => {
    const game = remove(act(annasAuction(['anna', 'ben', 'cleo']), 'ben', { type: 'bid', amount: 50 }), 'cleo');
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', phase: { type: 'turn' } });
    expect(game.state.holdings.paris!.ownerId).toBeNull();
    expect(cash(game, 'ben')).toBe(1500);
  });

  it('stops the auction when the player whose turn it is leaves', () => {
    const game = remove(act(annasAuction(), 'ben', { type: 'bid', amount: 50 }), 'anna');
    expect(game.state).toMatchObject({ currentPlayerId: 'ben', phase: { type: 'turn' } });
    expect(game.state.holdings.paris!.ownerId).toBeNull();
    expect(cash(game, 'ben')).toBe(1500);
  });

  it('gives everything to the player they owe, even if they could still have paid', () => {
    const debt = annaInDebt({ rome: 5, amsterdam: 5, madrid: 5 });
    const game = remove(debt, 'anna');
    expect(game.state.holdings.rome).toMatchObject({ ownerId: 'ben', level: 0 });
    // €100 cash and half price for 15 levels of €200.
    expect(cash(game, 'ben') - cash(debt, 'ben')).toBe(100 + 15 * 100);
  });

  it('cancels a debt owed to the player who left', () => {
    const game = remove(annaInDebt({}), 'ben');
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', debts: [], phase: { type: 'turn' } });
    expect(cash(game, 'anna')).toBe(100);
  });

  it('gives promised properties to the lender', () => {
    const game = remove(securedLoan(give(newGame(), 'anna', { rome: 0 }), 'cleo', 'rome'), 'anna');
    expect(game.state.holdings.rome!.ownerId).toBe('cleo');
    expect(game.state.p2pLoans).toEqual([]);
  });

  it('does not count as the first bankruptcy, but ends the game when one player is left', () => {
    let game = remove(newGame(undefined, { endTrigger: { type: 'firstBankruptcy' } }), 'cleo');
    expect(game.state.phase.type).toBe('turn');
    game = remove(game, 'anna');
    expect(game.state.phase).toEqual({ type: 'gameOver', winnerIds: ['ben'] });
    expect(() => withoutPlayer(game, 'ben', 0)).toThrow('game is over');
  });

  it('refuses to remove someone twice', () => {
    expect(() => remove(remove(newGame(), 'cleo'), 'cleo')).toThrow('already out');
  });
});

describe('the end of the game', () => {
  const playRound = (game: Game, now = 0) => {
    let next = game;
    for (const id of ['anna', 'ben', 'cleo']) next = act(rollOnto(next, 'free-parking'), id, { type: 'endTurn' }, now);
    return next;
  };

  it('ends after the last round and names the winner', () => {
    let game = give(newGame(undefined, { endTrigger: { type: 'turnLimit', rounds: 2 } }), 'ben', { paris: 0 });
    game = playRound(game);
    expect(game.state).toMatchObject({ round: 2, phase: { type: 'turn' } });
    game = playRound(game);
    expect(game.state.phase).toEqual({ type: 'gameOver', winnerIds: ['ben'] });
    expect(() => act(game, 'anna', { type: 'rollDice' })).toThrow('game is over');
  });

  it('finishes the round after time runs out, and can end in a shared win', () => {
    let game = newGame(undefined, { endTrigger: { type: 'timeLimitMinutes', minutes: 10 } });
    game = playRound(game, 9 * 60_000);
    game = act(rollOnto(game, 'free-parking'), 'anna', { type: 'endTurn' }, 11 * 60_000);
    expect(game.state.phase.type).toBe('turn');
    game = act(rollOnto(game, 'free-parking'), 'ben', { type: 'endTurn' }, 11 * 60_000);
    game = act(rollOnto(game, 'free-parking'), 'cleo', { type: 'endTurn' }, 11 * 60_000);
    expect(game.state.phase).toEqual({ type: 'gameOver', winnerIds: ['anna', 'ben', 'cleo'] });
  });

  it('ends on the first bankruptcy, or when one player is left', () => {
    const first = act(annaInDebt({}, { endTrigger: { type: 'firstBankruptcy' } }), 'anna', { type: 'declareBankruptcy' });
    expect(first.state.phase).toEqual({ type: 'gameOver', winnerIds: ['ben'] });

    const standing = { endTrigger: { type: 'lastPlayerStanding' } } as const;
    let game = act(annaInDebt({}, standing), 'anna', { type: 'declareBankruptcy' });
    expect(game.state.phase.type).toBe('turn');
    game = rollOnto(setCash(game, 'ben', 10), 'free-parking');
    game = act(game, 'ben', { type: 'endTurn' });
    game = act(rollOnto(setCash(game, 'cleo', 0), 'paris'), 'cleo', { type: 'declareBankruptcy' });
    expect(game.state.phase).toEqual({ type: 'gameOver', winnerIds: ['ben'] });
  });
});

describe('the engine itself', () => {
  it('records why the share price moved', () => {
    const game = act(rollOnto(newGame(), 'paris'), 'anna', { type: 'buyProperty' });
    const line = game.state.log.at(-1)!;
    expect(line.text).toBe('anna bought Paris for €400');
    expect(line.priceChange).toBeCloseTo(200 / 100);
  });

  it('never changes the game it is given', () => {
    const game = rollOnto(newGame(), 'paris');
    const copy = structuredClone(game.state);
    act(game, 'anna', { type: 'buyProperty' });
    expect(game.state).toEqual(copy);
  });

  it('keeps its state as plain JSON and rejects unknown players', () => {
    const { state } = rollOnto(newGame(), 'paris');
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    expect(() => applyAction(newGame(), { type: 'rollDice', playerId: 'zoe' }, 0)).toThrow('not in this game');
  });
});
