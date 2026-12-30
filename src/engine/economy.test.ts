import { describe, expect, it } from 'vitest';
import { sellShares } from './bank';
import { gameData } from '../data';
import {
  availableCredit, creditLimit, euro, goReserve, maxBankLoan, netWorth, openingMoney, playerById, sharePrice, shareValue, standings,
  worthOf,
} from './index';
import { randomInt } from './random';
import { act, assertInvariants, cash, give, newGame, rollOnto, setCash, withState } from './testHelpers';

describe('setup', () => {
  it('deals €1,500 each and splits the rest 90/10', () => {
    const { state } = newGame(['anna', 'ben', 'cleo', 'dan']);
    expect(state.players.map((p) => p.cash)).toEqual([1500, 1500, 1500, 1500]);
    expect(state.bank.operatingReserve).toBe(13_122);
    expect(state.bank.marketBackingPool).toBe(1_458);
    expect(sharePrice(state)).toBeCloseTo(14.58);
    // What the setup page shows is what the game does.
    expect(openingMoney(gameData.bank, 4)).toEqual({ supply: 20_580, dealt: 6000, operatingReserve: 13_122, marketBackingPool: 1_458 });
  });

  it('writes amounts the way players read them', () => {
    expect([0, 50, 999, 1000, 20_580, 1_234_567, -20, -1500].map(euro)).toEqual([
      '€0', '€50', '€999', '€1,000', '€20,580', '€1,234,567', '−€20', '−€1,500',
    ]);
  });
});

describe('proof 1: building and the finite supply', () => {
  it('buys a street and builds from empty to a hotel at once', () => {
    let game = act(rollOnto(newGame(), 'vilnius'), 'anna', { type: 'buyProperty' });
    game = act(game, 'anna', { type: 'build', tileId: 'vilnius', levels: 5 });
    expect(game.state.holdings.vilnius).toMatchObject({ ownerId: 'anna', level: 5 });
    expect(cash(game, 'anna')).toBe(1500 - 60 - 5 * 50);
    expect(game.state.bank).toMatchObject({ houses: 32, hotels: 11 });
    assertInvariants(game);
  });

  it('returns 4 houses to the Bank when they become a hotel', () => {
    const before = give(newGame(), 'anna', { paris: 4 });
    expect(before.state.bank.houses).toBe(28);
    const after = act(before, 'anna', { type: 'build', tileId: 'paris', levels: 1 });
    expect(after.state.bank).toMatchObject({ houses: 32, hotels: 11 });
  });

  it('refuses to build when the Bank is out of pieces', () => {
    const noHotels = withState(give(newGame(), 'anna', { riga: 0 }), (s) => { s.bank.hotels = 0; });
    expect(() => act(noHotels, 'anna', { type: 'build', tileId: 'riga', levels: 5 })).toThrow('no hotels left');
    const oneHouse = withState(noHotels, (s) => { s.bank.houses = 1; });
    expect(() => act(oneHouse, 'anna', { type: 'build', tileId: 'riga', levels: 2 })).toThrow('enough houses');
    expect(act(oneHouse, 'anna', { type: 'build', tileId: 'riga', levels: 1 }).state.bank.houses).toBe(0);
  });

  it('needs houses in the Bank to step down from a hotel, but not to sell it completely', () => {
    const game = withState(give(newGame(), 'anna', { riga: 5 }), (s) => { s.bank.houses = 2; });
    expect(() => act(game, 'anna', { type: 'sellBuildings', tileId: 'riga', levels: 1 })).toThrow('enough houses');
    const sold = act(game, 'anna', { type: 'sellBuildings', tileId: 'riga', levels: 5 });
    expect(cash(sold, 'anna')).toBe(1500 + 5 * 25);
    expect(sold.state.bank).toMatchObject({ houses: 2, hotels: 12 });
  });

  it('lets everyone build on any of their streets, also during the turn of someone else', () => {
    let game = give(give(newGame(), 'anna', { riga: 0 }), 'ben', { paris: 1 });
    game = act(game, 'ben', { type: 'build', tileId: 'paris', levels: 2 });
    expect(game.state.holdings.paris!.level).toBe(3);
    expect(cash(game, 'ben')).toBe(1500 - 2 * 200);
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, phase: { type: 'turn' } });

    // While Anna decides about a purchase, and from jail.
    game = withState(rollOnto(game, 'rome'), (s) => { playerById(s, 'ben').inJail = true; });
    expect(game.state.phase.type).toBe('buyDecision');
    game = act(game, 'ben', { type: 'build', tileId: 'paris', levels: 1 });
    game = act(game, 'anna', { type: 'build', tileId: 'riga', levels: 1 });
    expect(game.state).toMatchObject({ holdings: { paris: { level: 4 }, riga: { level: 1 } }, phase: { type: 'buyDecision', tileId: 'rome' } });
    assertInvariants(game);
  });

  it('only builds on your own streets, and not above a hotel', () => {
    const game = give(give(newGame(), 'anna', { riga: 1, 'east-station': 0 }), 'ben', { paris: 0 });
    const build = (tileId: string, levels: number) => () => act(game, 'anna', { type: 'build', tileId, levels });
    expect(build('paris', 1)).toThrow('do not own Paris');
    expect(build('rome', 1)).toThrow('do not own Rome');
    expect(build('east-station', 1)).toThrow('only build on streets');
    expect(build('go', 1)).toThrow('not a property');
    expect(build('riga', 5)).toThrow('above a hotel');
    expect(build('riga', 0)).toThrow('at least 1');
  });

  it('keeps the money for a highest bid, so an auction can always be paid', () => {
    let game = give(setCash(newGame(), 'ben', 500), 'ben', { berlin: 0 });
    game = act(rollOnto(game, 'paris'), 'anna', { type: 'declineProperty' });
    game = act(game, 'ben', { type: 'bid', amount: 250 });
    expect(() => act(game, 'ben', { type: 'build', tileId: 'berlin', levels: 2 })).toThrow('keep €250');
    game = act(game, 'ben', { type: 'build', tileId: 'berlin', levels: 1 });
    game = act(game, 'cleo', { type: 'passBid' });
    expect(game.state.holdings).toMatchObject({ paris: { ownerId: 'ben' }, berlin: { level: 1 } });
    expect(cash(game, 'ben')).toBe(500 - 250 - 200);
  });

  it('respects the build-on-purchase-turn setting', () => {
    const start = newGame(undefined, { allowBuildOnPurchaseTurn: false });
    const game = act(rollOnto(start, 'riga'), 'anna', { type: 'buyProperty' });
    const build = { type: 'build', tileId: 'riga', levels: 1 } as const;
    expect(() => act(game, 'anna', build)).toThrow('on the turn you get');
    expect(act(act(game, 'anna', { type: 'endTurn' }), 'anna', build).state.holdings.riga!.level).toBe(1);
  });
});

describe('proof 2: the market can always pay everyone', () => {
  it('pays all shares in full, in any order, for 2,000 random markets', () => {
    const random = { randomSeed: 42 };
    for (let run = 0; run < 2000; run++) {
      const { state } = withState(newGame(['a', 'b', 'c', 'd', 'e']), (s) => {
        // From a nearly empty pool to a very large one, with tiny and huge holdings.
        s.bank.marketBackingPool = randomInt(random, 10 ** (1 + randomInt(random, 5)));
        for (const p of s.players) p.shares = (randomInt(random, 1e9) / 1e9) * 10 ** randomInt(random, 7);
      });
      const quotes = state.players.map((p) => shareValue(state, p.shares));
      expect(quotes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(state.bank.marketBackingPool);

      const order = run % 2 ? [0, 1, 2, 3, 4] : [4, 2, 0, 3, 1];
      for (const index of order) {
        const player = state.players[index]!;
        const before = player.cash;
        if (shareValue(state, player.shares) > 0) sellShares(state, player, 'all');
        // Nobody gets less because others sold first.
        expect(player.cash - before).toBeGreaterThanOrEqual(quotes[index]!);
        expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('keeps the price flat when shares are bought, and gives the same money straight back', () => {
    const start = newGame();
    for (const amount of [1, 7, 99, 100, 333, 1500]) {
      const bought = act(start, 'anna', { type: 'buyShares', amount });
      expect(sharePrice(bought.state)).toBeCloseTo(sharePrice(start.state), 9);
      const sold = act(bought, 'anna', { type: 'sellShares', shares: 'all' });
      expect(cash(sold, 'anna')).toBe(1500);
      expect(playerById(sold.state, 'anna').shares).toBe(0);
    }
  });

  it('lets everyone trade shares at any time, also during the turn of someone else', () => {
    let game = act(newGame(), 'ben', { type: 'buyShares', amount: 200 });
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, phase: { type: 'turn' } });
    game = rollOnto(game, 'paris');
    game = act(game, 'cleo', { type: 'buyShares', amount: 100 });
    game = act(game, 'ben', { type: 'sellShares', shares: 'all' });
    expect(game.state.phase).toEqual({ type: 'buyDecision', tileId: 'paris' });
    expect(['ben', 'cleo'].map((id) => cash(game, id))).toEqual([1500, 1400]);

    // During an auction, but not with the money for the highest bid.
    game = act(act(game, 'anna', { type: 'declineProperty' }), 'ben', { type: 'bid', amount: 1000 });
    expect(() => act(game, 'ben', { type: 'buyShares', amount: 501 })).toThrow('keep €1,000');
    game = act(act(game, 'ben', { type: 'buyShares', amount: 500 }), 'cleo', { type: 'passBid' });
    expect(game.state.holdings.paris!.ownerId).toBe('ben');
    expect(cash(game, 'ben')).toBe(0);
    assertInvariants(game);
  });

  it('pauses buying when the pool is empty instead of dividing by zero', () => {
    const game = withState(newGame(), (s) => { s.bank.marketBackingPool = 0; });
    expect(() => act(game, 'anna', { type: 'buyShares', amount: 100 })).toThrow('paused');
  });

  it('refuses amounts that are not whole euros', () => {
    for (const amount of [0, -5, 1.5, NaN, Infinity]) {
      expect(() => act(newGame(), 'anna', { type: 'buyShares', amount })).toThrow('whole number');
    }
    expect(() => act(newGame(), 'anna', { type: 'sellShares', shares: 1 })).toThrow('that many shares');
  });
});

describe('proof 3: loans cannot pump the share price', () => {
  const rich = give(newGame(), 'anna', { paris: 0, amsterdam: 0, rome: 0 });

  it('leaves the price unchanged when borrowing and when repaying principal', () => {
    const price = sharePrice(rich.state);
    const borrowed = act(rich, 'anna', { type: 'borrow', amount: 1000 });
    expect(playerById(borrowed.state, 'anna')).toMatchObject({ cash: 2500, bankPrincipalOwed: 1000, bankInterestOwed: 100 });
    expect(sharePrice(borrowed.state)).toBe(price);

    const interestPaid = act(borrowed, 'anna', { type: 'repayBank', amount: 100 });
    expect(interestPaid.state.bank.marketBackingPool - rich.state.bank.marketBackingPool).toBe(50);
    const repaid = act(interestPaid, 'anna', { type: 'repayBank', amount: 1000 });
    expect(sharePrice(repaid.state)).toBe(sharePrice(interestPaid.state));
    expect(playerById(repaid.state, 'anna')).toMatchObject({ bankPrincipalOwed: 0, bankInterestOwed: 0 });
  });

  it('lets everyone borrow and repay at any time, but not with money that is owed or bid', () => {
    let game = act(give(newGame(), 'ben', { rome: 0 }), 'ben', { type: 'borrow', amount: 100 });
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, phase: { type: 'turn' } });
    game = act(act(rollOnto(game, 'paris'), 'ben', { type: 'repayBank', amount: 10 }), 'anna', { type: 'declineProperty' });
    expect(cash(game, 'ben')).toBe(1590);

    game = act(game, 'ben', { type: 'bid', amount: 1499 });
    expect(() => act(game, 'ben', { type: 'repayBank', amount: 92 })).toThrow('keep €1,499');
    game = act(act(game, 'ben', { type: 'borrow', amount: 20 }), 'ben', { type: 'repayBank', amount: 100 });
    game = act(game, 'cleo', { type: 'passBid' });
    expect(game.state.holdings.paris!.ownerId).toBe('ben');
    expect(playerById(game.state, 'ben')).toMatchObject({ cash: 11, bankPrincipalOwed: 22, bankInterestOwed: 0 });
    assertInvariants(game);
  });

  it('loses money on every round of borrow, buy shares, repay and sell', () => {
    for (const principal of [1, 9, 100, 1070]) {
      let game = setCash(rich, 'anna', 6000);
      let worth = netWorth(game, 'anna');
      for (let i = 0; i < 25; i++) {
        game = act(game, 'anna', { type: 'borrow', amount: principal });
        const { bankInterestOwed } = playerById(game.state, 'anna');
        game = act(game, 'anna', { type: 'buyShares', amount: cash(game, 'anna') - bankInterestOwed });
        game = act(game, 'anna', { type: 'repayBank', amount: bankInterestOwed });
        game = act(game, 'anna', { type: 'sellShares', shares: 'all' });
        game = act(game, 'anna', { type: 'repayBank', amount: principal });
        assertInvariants(game);
        const now = netWorth(game, 'anna');
        expect(now).toBeLessThan(worth);
        worth = now;
      }
    }
  });

  it('never profits from buying a deed and selling it back, even owning most shares', () => {
    let game = withState(rollOnto(newGame(['anna', 'ben']), 'paris'), (s) => { playerById(s, 'anna').shares = 1e6; });
    const worth = netWorth(game, 'anna');
    game = act(act(game, 'anna', { type: 'buyProperty' }), 'anna', { type: 'sellDeed', tileId: 'paris' });
    expect(netWorth(game, 'anna')).toBeLessThanOrEqual(worth);
    expect(() => newGame(undefined, { bankBuybackRate: 0.51 })).toThrow('between 0% and 50%');
  });
});

describe('proof 4: credit limits and final net worth', () => {
  it('drops available credit to 0 when the properties behind a loan are sold, without forcing repayment', () => {
    let game = give(newGame(), 'anna', { paris: 0, riga: 0 });
    expect(creditLimit(game, 'anna')).toBe(460);
    game = act(game, 'anna', { type: 'borrow', amount: 300 });
    expect(availableCredit(game, 'anna')).toBe(160);
    game = act(game, 'anna', { type: 'sellDeed', tileId: 'paris' });
    expect(creditLimit(game, 'anna')).toBe(60);
    expect(availableCredit(game, 'anna')).toBe(0);
    expect(playerById(game.state, 'anna')).toMatchObject({ cash: 1500 + 300 + 200, bankPrincipalOwed: 300 });
    expect(() => act(game, 'anna', { type: 'borrow', amount: 1 })).toThrow('€0');
  });

  it('counts Bank debt and player loans in net worth', () => {
    let game = give(newGame(), 'anna', { paris: 2, riga: 5 });
    game = act(game, 'anna', { type: 'borrow', amount: 205 });
    game = act(game, 'anna', { type: 'buyShares', amount: 300 });
    game = act(game, 'anna', { type: 'offerLoan', lenderId: 'anna', borrowerId: 'ben', amount: 120, collateralTileId: null });
    game = act(game, 'ben', { type: 'acceptOffer', offerId: game.state.offers[0]!.id });
    const properties = 400 + 60 + 2 * 200 + 5 * 50;
    // Lending is neutral: €120 less cash, €120 owed to Anna. The loan costs its €21 interest.
    expect(netWorth(game, 'anna')).toBe(1500 + properties - 21);
    expect(netWorth(game, 'ben')).toBe(1500);
    expect(cash(game, 'ben')).toBe(1620);
    expect(worthOf(game, 'anna')).toEqual({
      cash: 1500 + 205 - 300 - 120, shares: 300, properties: 460, buildings: 650, bankDebt: 226, playerLoans: 120, total: 1500 + properties - 21,
    });
    expect(worthOf(game, 'ben')).toMatchObject({ cash: 1620, playerLoans: -120, total: 1500 });
  });

  it('breaks ties by cash, then by lowest Bank debt', () => {
    let game = give(newGame(['anna', 'ben', 'cleo']), 'ben', { riga: 0 });
    game = setCash(game, 'ben', 1440);
    game = withState(game, (s) => {
      Object.assign(playerById(s, 'cleo'), { bankPrincipalOwed: 60 });
      s.holdings.vilnius = { ownerId: 'cleo', level: 0, acquiredOnTurn: 0 };
    });
    expect(standings(game).map((entry) => [entry.playerId, entry.rank])).toEqual([['anna', 1], ['cleo', 2], ['ben', 3]]);
  });
});

describe('GO money never runs out', () => {
  it('keeps loans away from one GO payment per player', () => {
    const game = withState(give(newGame(), 'anna', { paris: 0 }), (s) => {
      playerById(s, 'ben').cash += s.bank.operatingReserve - 650;
      s.bank.operatingReserve = 650;
    });
    expect(goReserve(game)).toBe(600);
    expect(maxBankLoan(game, 'anna')).toBe(50);
  });

  it('prints only the missing euros when the Bank is empty', () => {
    const poor = withState(newGame(), (s) => {
      playerById(s, 'ben').cash += s.bank.operatingReserve + s.bank.marketBackingPool - 50;
      s.bank.operatingReserve = 30;
      s.bank.marketBackingPool = 20;
    });
    const game = rollOnto(poor, 'go');
    expect(cash(game, 'anna')).toBe(1700);
    expect(game.state.bank).toMatchObject({ operatingReserve: 0, marketBackingPool: 0, emergencyIssued: 150 });
    assertInvariants(game);
  });

  it('never prints money for anything else', () => {
    const poor = withState(give(newGame(), 'anna', { paris: 0 }), (s) => {
      playerById(s, 'ben').cash += s.bank.operatingReserve + s.bank.marketBackingPool - 30;
      s.bank.operatingReserve = 30;
      s.bank.marketBackingPool = 0;
    });
    const game = act(poor, 'anna', { type: 'sellDeed', tileId: 'paris' });
    expect(cash(game, 'anna')).toBe(1530);
    expect(game.state.bank.emergencyIssued).toBe(0);
  });
});
