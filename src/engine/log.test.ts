import { describe, expect, it } from 'vitest';
import { playerById, type Game } from './index';
import { act, give, newGame, positionOf, roll, rollOnto, setCash, withState } from './testHelpers';

const linesOf = (game: Game) => game.state.log.map((line) => line.text);
/** What was added to the history since an earlier moment. */
const since = (before: Game, after: Game) => linesOf(after).slice(before.state.log.length);
const lastOffer = (game: Game) => game.state.offers.at(-1)!.id;

function topCard(game: Game, deck: 'chance' | 'communityChest', cardId: string): Game {
  return withState(game, (state) => { state.decks[deck] = [cardId, ...state.decks[deck].filter((id) => id !== cardId)]; });
}

describe('the history', () => {
  it('tells what happens in a turn, in order', () => {
    const game = withState(newGame(), (state) => { playerById(state, 'anna').position = positionOf('paris'); });
    const landed = roll(game, [1, 3]);
    expect(linesOf(landed)).toEqual(['anna rolled 1 and 3 and landed on Vilnius', 'anna collected €200 for GO']);
    const bought = act(landed, 'anna', { type: 'buyProperty' });
    expect(since(landed, bought)).toEqual(['anna bought Vilnius for €60']);
    expect(bought.state.log.at(-1)).toMatchObject({ round: 1, playerId: 'anna' });
  });

  it('names both sides of rent, and does not move the share price for it', () => {
    const game = rollOnto(give(newGame(), 'ben', { paris: 0 }), 'paris');
    expect(game.state.log.at(-1)).toMatchObject({ text: 'anna paid ben €50 (rent for Paris)', priceChange: 0 });
  });

  it('says once when a player cannot pay', () => {
    const start = give(setCash(newGame(), 'anna', 1990), 'ben', { paris: 5 });
    const game = rollOnto(give(start, 'anna', { riga: 0 }), 'paris');
    const raised = act(game, 'anna', { type: 'sellDeed', tileId: 'riga' });
    expect(linesOf(act(raised, 'anna', { type: 'payDebt' })).slice(1)).toEqual([
      'anna owes ben €2,000 (rent for Paris) and has only €1,990',
      'anna sold Riga to the Bank for €30',
      'anna paid ben €2,000 (rent for Paris)',
    ]);
  });

  it('says what a card did', () => {
    const sentOn = rollOnto(topCard(newGame(), 'chance', 'ch-warsaw'), 'chance-1');
    expect(linesOf(sentOn)).toEqual([
      'anna rolled 1 and 2 and landed on Chance',
      'anna drew Chance: Business trip. Advance to Warsaw. If you pass GO, collect €200.',
      'anna moved to Warsaw',
    ]);
    const back = rollOnto(topCard(newGame(), 'chance', 'ch-back'), 'chance-1');
    expect(linesOf(back)).toContain('anna moved back to Income Tax');
    const paid = rollOnto(topCard(newGame(), 'communityChest', 'cc-savings'), 'chest-2');
    expect(linesOf(paid).at(-1)).toBe('anna got €100 from the Bank');
  });

  it('follows a player in and out of jail', () => {
    const jailed = rollOnto(newGame(), 'go-to-jail');
    expect(linesOf(jailed)).toEqual(['anna rolled 1 and 2 and landed on Go to Jail', 'anna went to jail']);
    const waiting = withState(jailed, (state) => { state.mustRoll = true; });
    expect(since(waiting, roll(waiting, [1, 2]))).toEqual(['anna rolled 1 and 2 and stays in jail']);
    expect(since(waiting, roll(waiting, [5, 5]))).toEqual(['anna rolled 5 and 5, left jail and landed on Free Parking']);
    const lastTry = withState(waiting, (state) => { playerById(state, 'anna').failedJailRolls = 2; });
    expect(since(lastTry, roll(lastTry, [4, 6]))).toEqual([
      'anna rolled 4 and 6 and has to pay to leave jail', 'anna paid €50 (the jail fine)', 'anna landed on Free Parking',
    ]);
  });

  it('follows buildings, shares and loans', () => {
    let game = give(newGame(), 'anna', { paris: 0 });
    game = act(game, 'anna', { type: 'build', tileId: 'paris', levels: 5 });
    game = act(game, 'anna', { type: 'sellBuildings', tileId: 'paris', levels: 2 });
    game = act(game, 'anna', { type: 'sellBuildings', tileId: 'paris', levels: 3 });
    game = act(game, 'anna', { type: 'borrow', amount: 100 });
    game = act(game, 'anna', { type: 'repayBank', amount: 110 });
    game = act(game, 'anna', { type: 'sellDeed', tileId: 'paris' });
    expect(linesOf(game)).toEqual([
      'anna built Paris up to a hotel for €1,000',
      'anna sold buildings in Paris for €200 and kept 3 houses',
      'anna sold all buildings in Paris for €300',
      'anna borrowed €100 from the Bank',
      'anna repaid €110 to the Bank, with €10 interest',
      'anna sold Paris to the Bank for €200',
    ]);
    const traded = act(act(newGame(), 'anna', { type: 'buyShares', amount: 200 }), 'anna', { type: 'sellShares', shares: 'all' });
    expect(linesOf(traded)).toEqual([
      expect.stringMatching(/^anna bought \d+\.\d\d shares for €200$/), expect.stringMatching(/^anna sold \d+\.\d\d shares for €200$/),
    ]);
  });

  it('follows deals between players, once they are agreed', () => {
    let game = give(newGame(), 'anna', { riga: 2, rome: 0 });
    game = act(game, 'anna', {
      type: 'offerTrade', toId: 'ben',
      give: { cash: 50, tileIds: ['riga'], jailCards: 0 }, get: { cash: 300, tileIds: [], jailCards: 0 },
    });
    expect(linesOf(game)).toEqual([]);
    game = act(game, 'ben', { type: 'acceptOffer', offerId: lastOffer(game) });
    game = act(game, 'anna', { type: 'offerLoan', lenderId: 'cleo', borrowerId: 'anna', amount: 1200, collateralTileId: 'rome' });
    game = act(game, 'cleo', { type: 'acceptOffer', offerId: lastOffer(game) });
    game = act(game, 'anna', { type: 'repayPlayer', loanId: game.state.p2pLoans[0]!.id, amount: 200 });
    expect(linesOf(game)).toEqual([
      'anna gave ben €50 and Riga with 2 houses for €300',
      'cleo lent anna €1,200, with Rome as a guarantee',
      'anna repaid €200 to cleo',
    ]);
  });

  it('follows an auction from start to end', () => {
    let game = act(rollOnto(newGame(), 'paris'), 'anna', { type: 'declineProperty' });
    game = act(game, 'ben', { type: 'bid', amount: 120 });
    const sold = act(game, 'cleo', { type: 'passBid' });
    expect(linesOf(sold).slice(1)).toEqual(['anna sent Paris to auction', 'ben won Paris at auction for €120']);

    const unwanted = act(act(act(rollOnto(newGame(), 'paris'), 'anna', { type: 'declineProperty' }), 'ben', { type: 'passBid' }), 'cleo', { type: 'passBid' });
    expect(unwanted.state.log.at(-1)).toMatchObject({ text: 'Nobody wanted Paris at auction', playerId: null });
    const alone = act(rollOnto(newGame(['anna', 'ben']), 'paris'), 'anna', { type: 'declineProperty' });
    expect(linesOf(alone).at(-1)).toBe('anna did not buy Paris');
  });

  it('says who gets what is left of a bankrupt player', () => {
    const game = rollOnto(give(give(setCash(newGame(), 'anna', 10), 'ben', { paris: 5 }), 'anna', { riga: 1 }), 'paris');
    expect(since(game, act(game, 'anna', { type: 'declareBankruptcy' }))).toEqual([
      'anna sold all buildings in Riga for €25', 'anna went bankrupt, and ben got what was left',
    ]);
    const taxed = rollOnto(setCash(newGame(), 'anna', 10), 'income-tax');
    expect(linesOf(act(taxed, 'anna', { type: 'declareBankruptcy' })).at(-1)).toBe('anna went bankrupt');
  });

  it('keeps only the latest 200 lines, each with its own number', () => {
    let game = give(newGame(), 'anna', { riga: 0 });
    for (let i = 0; i < 130; i++) {
      game = act(game, 'anna', { type: 'borrow', amount: 10 });
      game = act(game, 'anna', { type: 'repayBank', amount: 11 });
    }
    const ids = game.state.log.map((line) => line.id);
    expect(ids).toHaveLength(200);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
    expect(linesOf(game).at(-1)).toContain('repaid');
  });
});
