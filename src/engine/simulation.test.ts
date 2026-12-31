import { describe, expect, it } from 'vitest';
import { gameData } from '../data';
import {
  activePlayers, createGame, creditLimit, holdingOf, lowestBid, maxBankLoan, playerById, propertiesOf, RuleError, totalBankDebt, withoutPlayer,
  type Game,
} from './index';
import { randomInt } from './random';
import { act, assertInvariants, newGame, type Move } from './testHelpers';

const NAMES = ['anna', 'ben', 'cleo', 'dan', 'eva', 'finn', 'gia', 'hugo'];

/** A careless player who tries random legal and illegal moves, so rare situations come up often. */
function randomMove(game: Game, random: { randomSeed: number }): [string, Move] {
  const { state } = game;
  const { phase } = state;
  const pick = <T,>(items: readonly T[]): T | undefined => items[randomInt(random, items.length)];
  const upTo = (max: number) => 1 + randomInt(random, Math.max(1, max));
  const chance = (percent: number) => randomInt(random, 100) < percent;

  // Building, shares and loans do not wait for anyone's turn.
  if (chance(4)) {
    const trader = pick(activePlayers(state))!;
    return [trader.id, chance(50) ? { type: 'buyShares', amount: upTo(trader.cash) } : { type: 'sellShares', shares: 'all' }];
  }
  if (chance(4)) {
    const { id, cash } = pick(activePlayers(state))!;
    const loan = pick(state.p2pLoans.filter(({ borrowerId }) => borrowerId === id));
    if (loan && chance(50)) return [id, { type: 'repayPlayer', loanId: loan.id, amount: upTo(Math.min(cash, loan.remainingAmount)) }];
    const debt = totalBankDebt(playerById(state, id));
    return [id, debt > 0 && chance(60) ? { type: 'repayBank', amount: upTo(Math.min(cash, debt)) } : { type: 'borrow', amount: upTo(maxBankLoan(game, id)) }];
  }
  if (chance(8)) {
    const builder = pick(activePlayers(state))!;
    const tile = pick(propertiesOf(game, builder.id));
    if (tile) return [builder.id, { type: 'build', tileId: tile.id, levels: upTo(5) }];
  }

  if (phase.type === 'auctionInvite') return [pick(phase.waiting)!, { type: chance(75) ? 'joinAuction' : 'skipAuction' }];
  if (phase.type === 'auction') {
    const bidder = playerById(state, phase.bidders[0]!);
    const amount = lowestBid(phase) - 1 + upTo(60);
    return [bidder.id, chance(60) && amount <= bidder.cash ? { type: 'bid', amount } : { type: 'passBid' }];
  }

  const open = pick(state.offers);
  if (open && chance(50)) return [open.toId, chance(80) ? { type: 'acceptOffer', offerId: open.id } : { type: 'cancelOffer', offerId: open.id }];

  const actorId = phase.type === 'debt' ? state.debts[0]!.debtorId : state.currentPlayerId;
  const actor = playerById(state, actorId);
  const owned = propertiesOf(game, actorId);
  const other = pick(activePlayers(state).filter((player) => player !== actor))!;

  if (chance(45)) {
    const tile = pick(owned);
    const theirs = pick(propertiesOf(game, other.id));
    const myLoan = pick(state.p2pLoans.filter((loan) => loan.borrowerId === actorId));
    const moves: (Move | false | undefined)[] = [
      { type: 'buyShares', amount: upTo(actor.cash) },
      { type: 'sellShares', shares: chance(50) ? 'all' : actor.shares * (randomInt(random, 100) / 100) },
      { type: 'borrow', amount: upTo(maxBankLoan(game, actorId)) },
      { type: 'repayBank', amount: upTo(Math.min(actor.cash, totalBankDebt(actor))) },
      tile && { type: 'sellBuildings', tileId: tile.id, levels: upTo(holdingOf(state, tile.id).level) },
      tile && { type: 'sellDeed', tileId: tile.id },
      myLoan && { type: 'repayPlayer', loanId: myLoan.id, amount: upTo(myLoan.remainingAmount) },
      {
        type: 'offerLoan', lenderId: other.id, borrowerId: actorId, amount: upTo(other.cash),
        collateralTileId: tile && chance(60) ? tile.id : null,
      },
      { type: 'offerLoan', lenderId: actorId, borrowerId: other.id, amount: upTo(actor.cash), collateralTileId: null },
      {
        type: 'offerTrade', toId: other.id,
        give: { cash: chance(50) ? upTo(actor.cash) : 0, tileIds: tile ? [tile.id] : [], jailCards: actor.jailCards.length },
        get: { cash: chance(50) ? upTo(other.cash) : 0, tileIds: theirs ? [theirs.id] : [], jailCards: 0 },
      },
    ];
    const move = pick(moves);
    if (move) return [actorId, move];
  }

  if (phase.type === 'debt') return [actorId, chance(50) ? { type: 'payDebt' } : { type: 'declareBankruptcy' }];
  if (phase.type === 'buyDecision') return [actorId, chance(70) ? { type: 'buyProperty' } : { type: 'declineProperty' }];
  if (actor.inJail && state.mustRoll && chance(40)) return [actorId, { type: chance(50) ? 'payJailFine' : 'useJailCard' }];
  return [actorId, { type: state.mustRoll ? 'rollDice' : 'endTurn' }];
}

describe('random full games', () => {
  it('keeps every invariant after every move, and always reaches an end', () => {
    const seen = new Set<string>();
    let moves = 0;

    for (let seed = 1; seed <= 40; seed++) {
      const random = { randomSeed: seed * 7919 };
      const endTrigger = seed % 3 ? { type: 'turnLimit' as const, rounds: 60 } : { type: 'firstBankruptcy' as const };
      const players = NAMES.slice(0, 2 + (seed % 7)).map((name) => ({ id: name, name }));
      // Every fifth game has a nearly empty Bank and a huge GO salary, to test what happens when it runs out.
      const smallBank = { ...gameData.bank, goSalary: 1000, denominations: [{ value: 1, count: players.length * 1500 + 600 }] };
      const data = seed % 5 ? gameData : { ...gameData, bank: smallBank };
      let game = createGame(data, { players, settings: { endTrigger }, seed, now: 0 });

      for (let step = 0; game.state.phase.type !== 'gameOver'; step++) {
        if (step > 60_000) expect.fail(`Game ${seed} never ended`);
        const [playerId, move] = randomMove(game, random);
        const { phase, currentPlayerId } = game.state;
        try {
          game = act(game, playerId, move);
        } catch (error) {
          // Refused moves are fine. Anything else is a bug in the engine.
          if (!(error instanceof RuleError)) throw error;
          continue;
        }
        moves++;
        if (phase.type === 'auction' && phase.byBank && game.state.phase.type === 'turn') {
          seen.add('auction of the Bank');
          const { ownerId } = game.state.holdings[phase.tileId]!;
          if (ownerId !== null) seen.add('auction of the Bank won');
        }
        seen.add(move.type === 'build' ? `build during ${phase.type}` : move.type);
        if (['build', 'buyShares', 'sellShares', 'borrow', 'repayBank', 'repayPlayer'].includes(move.type) && playerId !== currentPlayerId) {
          seen.add(`${move.type} in the turn of someone else`);
        }
        if (game.state.p2pLoans.some((loan) => loan.collateralTileId)) seen.add('secured loan');
        if (game.state.bank.emergencyIssued > 0) seen.add('printed GO money');
        for (const player of game.state.players) {
          if (player.bankPrincipalOwed > creditLimit(game, player.id)) seen.add('stripped collateral');
        }
        assertInvariants(game);
      }
    }

    expect(moves).toBeGreaterThan(10_000);
    // Proves the random games really reached every part of the rules.
    expect([...seen].sort()).toEqual([
      'acceptOffer', 'auction of the Bank', 'auction of the Bank won', 'bid', 'borrow', 'borrow in the turn of someone else', 'build during auction', 'build during auctionInvite', 'build during buyDecision', 'build during debt', 'build during turn',
      'build in the turn of someone else', 'buyProperty', 'buyShares',
      'buyShares in the turn of someone else', 'cancelOffer', 'declareBankruptcy', 'declineProperty', 'endTurn', 'joinAuction',
      'offerLoan', 'offerTrade', 'passBid', 'payDebt', 'payJailFine', 'printed GO money', 'repayBank',
      'repayBank in the turn of someone else', 'repayPlayer', 'repayPlayer in the turn of someone else', 'rollDice',
      'secured loan', 'sellBuildings', 'sellDeed', 'sellShares',
      'sellShares in the turn of someone else', 'skipAuction', 'stripped collateral', 'useJailCard',
    ]);
  }, 300_000);

  it('can lose players at any moment and still reach an end', () => {
    const phases = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const random = { randomSeed: seed * 104_729 };
      let game = newGame(NAMES.slice(0, 5), { endTrigger: { type: 'turnLimit', rounds: 25 } }, seed);
      for (let step = 0; game.state.phase.type !== 'gameOver'; step++) {
        if (step > 60_000) expect.fail(`Game ${seed} never ended`);
        const [playerId, move] = randomMove(game, random);
        try {
          if (randomInt(random, 150) === 0) {
            const leaver = activePlayers(game.state)[randomInt(random, activePlayers(game.state).length)]!;
            phases.add(game.state.phase.type);
            game = withoutPlayer(game, leaver.id, 0);
          } else {
            game = act(game, playerId, move);
          }
        } catch (error) {
          if (!(error instanceof RuleError)) throw error;
          continue;
        }
        assertInvariants(game);
        const { phase, currentPlayerId } = game.state;
        if (phase.type !== 'gameOver' && playerById(game.state, currentPlayerId).bankrupt) expect.fail('A player who is out has the turn');
      }
    }
    expect([...phases].sort()).toEqual(['auction', 'auctionInvite', 'buyDecision', 'debt', 'turn']);
  }, 120_000);

  it('replays exactly the same from the same seed', () => {
    const play = () => {
      const random = { randomSeed: 5 };
      let game = newGame(NAMES.slice(0, 4), {}, 99);
      for (let step = 0; step < 2000 && game.state.phase.type !== 'gameOver'; step++) {
        const [playerId, move] = randomMove(game, random);
        try { game = act(game, playerId, move); } catch { /* refused move */ }
      }
      return game.state;
    };
    expect(play()).toEqual(play());
  });
});
