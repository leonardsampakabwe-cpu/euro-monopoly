import { describe, expect, it } from 'vitest';
import { gameData } from '../data';
import { createGame, isProperty, playerById, upgradeState, withoutPlayer, type Game, type GameState, type Settings } from './index';
import { act, assertInvariants, cash, give, newGame, setCash, withState } from './testHelpers';

/** The same game, with a Bank that holds an auction at the start of every round it may. */
const always = (game: Game): Game => ({
  ...game, data: { ...gameData, bank: { ...gameData.bank, bankAuctions: { ...gameData.bank.bankAuctions, chancePercent: 100 } } },
});
/** Ends the last turn of a round, with only these properties unsold. */
function endRound(unsold: string[], { names, settings, round = 15, change = (game) => game, now }: {
  names?: string[]; settings?: Partial<Settings>; round?: number; change?: (game: Game) => Game; now?: number;
} = {}): Game {
  let game = newGame(names, settings);
  const last = game.state.players.at(-1)!.id;
  game = give(game, last, Object.fromEntries(gameData.board.tiles.filter(isProperty).filter(({ id }) => !unsold.includes(id)).map(({ id }) => [id, 0])));
  game = withState(change(game), (state) => { Object.assign(state, { currentPlayerId: last, mustRoll: false, round }); });
  return act(always(game), last, { type: 'endTurn' }, now);
}
const answer = (game: Game, answers: Record<string, boolean>) => Object.entries(answers).reduce(
  (next, [id, joins]) => act(next, id, { type: joins ? 'joinAuction' : 'skipAuction' }), game);

describe('auctions of the Bank', () => {
  it('invites everyone, and starts at the full price on the board', () => {
    let game = endRound(['paris']);
    expect(game.state.phase).toEqual({ type: 'auctionInvite', tileId: 'paris', startPrice: 400, waiting: ['anna', 'ben', 'cleo'], joined: [] });
    expect(() => act(game, 'anna', { type: 'rollDice' })).toThrow('right now');
    // In any order. The bidding still goes round the table.
    game = answer(game, { cleo: true, anna: false });
    expect(() => act(game, 'cleo', { type: 'skipAuction' })).toThrow('no auction for you');
    game = answer(game, { ben: true });
    expect(game.state.phase).toMatchObject({ type: 'auction', bidders: ['ben', 'cleo'], byBank: true });

    expect(() => act(game, 'ben', { type: 'bid', amount: 399 })).toThrow('at least €400');
    game = act(act(game, 'ben', { type: 'bid', amount: 400 }), 'cleo', { type: 'bid', amount: 430 });
    game = act(game, 'ben', { type: 'passBid' });
    expect(game.state.holdings.paris!.ownerId).toBe('cleo');
    expect(cash(game, 'cleo')).toBe(1500 - 430);
    // Then the round goes on as usual.
    expect(game.state).toMatchObject({ currentPlayerId: 'anna', mustRoll: true, phase: { type: 'turn' }, round: 16 });
    assertInvariants(game);
  });

  it('never leaves a player alone in an auction', () => {
    const nobodyWins = (game: Game) => {
      expect(game.state).toMatchObject({ currentPlayerId: 'anna', phase: { type: 'turn' } });
      expect(game.state.holdings.paris!.ownerId).toBeNull();
      expect(game.state.log.at(-1)!.text).toBe('Too few players for an auction, so Paris stays with the Bank');
    };
    const invited = endRound(['paris']);
    nobodyWins(answer(invited, { anna: true, ben: false, cleo: false }));
    // Stops asking as soon as two players cannot be reached any more.
    nobodyWins(answer(invited, { ben: false, cleo: false }));
    // One of the two backs out before anyone has bid.
    nobodyWins(act(answer(invited, { anna: true, ben: true, cleo: false }), 'anna', { type: 'passBid' }));
    // One of the two has spent the money in the meantime.
    const spent = act(answer(invited, { anna: true, ben: true }), 'anna', { type: 'buyShares', amount: 1200 });
    nobodyWins(answer(spent, { cleo: false }));
  });

  it('also works with two players, because both can join', () => {
    let game = answer(endRound(['paris'], { names: ['anna', 'ben'] }), { anna: true, ben: true });
    game = act(act(game, 'anna', { type: 'bid', amount: 400 }), 'ben', { type: 'passBid' });
    expect(game.state.holdings.paris!.ownerId).toBe('anna');
    assertInvariants(game);
  });

  it('needs the money for the first bid, which players can still raise', () => {
    const game = endRound(['paris'], { change: (g) => setCash(g, 'cleo', 390) });
    expect(() => act(game, 'cleo', { type: 'joinAuction' })).toThrow('You need €400 in cash');
    expect(act(act(game, 'cleo', { type: 'borrow', amount: 10 }), 'cleo', { type: 'joinAuction' }).state.phase).toMatchObject({ joined: ['cleo'] });
  });

  it('only offers what nobody owns and at least two players can pay', () => {
    const poor = (g: Game) => setCash(setCash(g, 'anna', 100), 'ben', 100);
    expect(endRound([]).state.phase.type).toBe('turn');
    expect(endRound(['paris'], { change: poor }).state.phase.type).toBe('turn');
    expect(endRound(['paris', 'riga'], { change: poor }).state.phase).toMatchObject({ tileId: 'riga', startPrice: 60 });
  });

  it('waits until later in the game', () => {
    const rounds = (limit: number) => ({ endTrigger: { type: 'turnLimit' as const, rounds: limit } });
    const phaseAfter = (round: number, settings: Partial<Settings>, now?: number) => endRound(['paris'], { round, settings, now }).state.phase.type;
    expect([phaseAfter(8, rounds(30)), phaseAfter(9, rounds(30))]).toEqual(['turn', 'auctionInvite']);
    // Sooner in a short game: after a third of the rounds or of the time.
    expect([phaseAfter(3, rounds(12)), phaseAfter(4, rounds(12))]).toEqual(['turn', 'auctionInvite']);
    const hour = { endTrigger: { type: 'timeLimitMinutes' as const, minutes: 60 } };
    expect([phaseAfter(3, hour, 19 * 60_000), phaseAfter(3, hour, 21 * 60_000)]).toEqual(['turn', 'auctionInvite']);
    // Only between rounds.
    const midRound = withState(newGame(), (state) => { Object.assign(state, { round: 15, mustRoll: false }); });
    expect(act(always(midRound), 'anna', { type: 'endTurn' }).state.phase.type).toBe('turn');
  });

  it('comes at random, about once every three rounds', () => {
    let count = 0;
    for (let seed = 0; seed < 600; seed++) {
      const game = withState(newGame(), (state) => { Object.assign(state, { currentPlayerId: 'cleo', mustRoll: false, round: 15, randomSeed: seed }); });
      if (act(game, 'cleo', { type: 'endTurn' }).state.phase.type === 'auctionInvite') count++;
    }
    expect(count).toBeGreaterThan(600 * 0.3);
    expect(count).toBeLessThan(600 * 0.4);
  });

  it('keeps deals closed, but not the Bank and the market', () => {
    const game = endRound(['paris']);
    expect(() => act(game, 'anna', { type: 'offerLoan', lenderId: 'anna', borrowerId: 'ben', amount: 1, collateralTileId: null })).toThrow('auction is over');
    expect(cash(act(game, 'ben', { type: 'buyShares', amount: 100 }), 'ben')).toBe(1400);
  });

  it('goes on when a player leaves', () => {
    const names = ['anna', 'ben', 'cleo', 'dan'];
    const invited = endRound(['paris'], { names });
    const waitingForBen = answer(invited, { anna: true, cleo: true, dan: false });
    expect(withoutPlayer(waitingForBen, 'ben', 0).state.phase).toMatchObject({ type: 'auction', bidders: ['anna', 'cleo'] });

    const bidding = act(answer(invited, { anna: true, ben: true, cleo: true, dan: false }), 'anna', { type: 'bid', amount: 500 });
    const withBid = act(bidding, 'ben', { type: 'bid', amount: 600 });
    // Without the highest bidder, the bidding starts again at the first price.
    expect(withoutPlayer(withBid, 'ben', 0).state.phase).toMatchObject({ bidders: ['cleo', 'anna'], highBid: 0, highBidderId: null, startPrice: 400 });
    expect(withoutPlayer(withBid, 'cleo', 0).state.phase).toMatchObject({ bidders: ['anna', 'ben'], highBid: 600 });
    expect(withoutPlayer(withBid, 'anna', 0).state).toMatchObject({ currentPlayerId: 'ben', phase: { type: 'turn' } });
  });

  it('opens an auction that was saved before the Bank held any', () => {
    const { state } = createGame(gameData, { players: ['a', 'b', 'c'].map((id) => ({ id, name: id })), seed: 1, now: 0 });
    const old = { ...state, phase: { type: 'auction', tileId: 'paris', bidders: ['b', 'c'], highBid: 0, highBidderId: null } } as unknown as GameState;
    const game = act({ data: gameData, state: upgradeState(old) }, 'b', { type: 'bid', amount: 1 });
    expect(game.state.phase).toMatchObject({ highBid: 1, byBank: false });
    expect(playerById(game.state, 'b').cash).toBe(1500);
  });
});
