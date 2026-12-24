import { describe, expect, it } from 'vitest';
import bankJson from '../../../data/bank.json';
import boardJson from '../../../data/board.json';
import cardsJson from '../../../data/cards.json';
import {
  applyAction,
  calculateAvailableCredit,
  calculateCreditLimit,
  calculateNetWorth,
  calculateRent,
  calculateSharePrice,
  calculateTotalBillSupply,
  createGame,
  getDebtRescueSummary,
  getTotalBuildingsInSystem,
  getTotalCashInSystem,
  rankPlayers,
  type ActionOptions,
  type BankConfig,
  type BoardConfig,
  type CardsConfig,
  type GameAction,
  type GameRulesConfig,
  type GameState,
} from '../index';

const bankConfig = bankJson as BankConfig;
const boardConfig = boardJson as BoardConfig;
const cardsConfig = cardsJson as CardsConfig;

function makeTestGame(
  playerCount = 4,
  rules?: Partial<GameRulesConfig>,
  customBank?: Partial<BankConfig>,
): GameState {
  const palette = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b'];
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
    color: palette[idx % palette.length],
  }));

  return createGame({
    bankConfig: { ...bankConfig, ...customBank },
    boardConfig,
    cardsConfig,
    players,
    rules,
    seed: 42,
    startedAtMs: 1_000_000,
  });
}

function mustApply(state: GameState, action: GameAction, options?: ActionOptions): GameState {
  const res = applyAction(state, action, options);
  if (!res.ok) {
    throw new Error(`Expected action ${action.type} to succeed, got error: ${res.error}`);
  }
  // Global conservation assertions after EVERY valid action
  expect(getTotalCashInSystem(res.state)).toBe(res.state.bank.initialTotalCashSupply);
  const buildings = getTotalBuildingsInSystem(res.state);
  expect(buildings.totalHouses).toBe(res.state.config.bank.buildings.houses);
  expect(buildings.totalHotels).toBe(res.state.config.bank.buildings.hotels);
  expect(res.state.bank.operatingReserve).toBeGreaterThanOrEqual(0);
  expect(res.state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
  return res.state;
}

describe('Phase 1 — Pure Game Engine & Economic Invariants', () => {
  it('initializes finite Bank supply with exact 90/10 bucket split and 100 anchor shares', () => {
    const state = makeTestGame(4);
    const totalBills = calculateTotalBillSupply(bankConfig);
    expect(totalBills).toBe(20580);
    expect(state.bank.initialTotalCashSupply).toBe(20580);

    const remaining = 20580 - 4 * 1500; // 14,580
    expect(state.bank.marketBackingPool).toBe(Math.floor(remaining * 0.1)); // 1,458
    expect(state.bank.operatingReserve).toBe(remaining - 1458); // 13,122
    expect(state.bank.bankAnchorShares).toBe(100);
    expect(calculateSharePrice(state)).toBeCloseTo(14.58, 6);
    expect(getTotalCashInSystem(state)).toBe(20580);
  });

  describe('Proof 1: Independent Build-Where-You-Land & Finite Building Pools', () => {
    it('allows single-landing 0→5 Hotel upgrade using 1 Hotel and 0 Houses without a monopoly', () => {
      // Give bank 0 houses and 1 hotel to prove 0→5 uses 0 houses!
      let state = makeTestGame(
        2,
        { allowBuildOnPurchaseTurn: true },
        { buildings: { houses: 0, hotels: 1 } },
      );

      // Move p1 to tile 1 (Lisbon Alfama: price €60, houseCost €50) — note we force 1+2=3 (Athens Plaka, €60, houseCost €50)
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 2] });
      expect(state.players[0].position).toBe(3);
      expect(state.phase).toBe('AWAITING_BUY_DECISION');

      // Buy Athens Plaka (€60) — does NOT own tile 1 (no monopoly!)
      state = mustApply(state, { type: 'BUY_PROPERTY', playerId: 'p1' });
      expect(state.properties[3].ownerId).toBe('p1');
      expect(state.phase).toBe('POST_ROLL');

      // Upgrade directly 0 -> 5 (Hotel) in one step: costs 5 * €50 = €250, consumes 1 Hotel and 0 Houses
      const cashBefore = state.players[0].cash;
      state = mustApply(state, {
        type: 'UPGRADE_TILE',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 5,
      });

      expect(state.properties[3].buildings).toBe(5);
      expect(state.players[0].cash).toBe(cashBefore - 250);
      expect(state.bank.housesAvailable).toBe(0);
      expect(state.bank.hotelsAvailable).toBe(0);

      // Rent is now Hotel rent (€450)
      expect(calculateRent(state, 3, 7)).toBe(450);

      // Trying to downgrade 5 -> 4 fails because Bank has 0 houses to replace the hotel
      const badDowngrade = applyAction(state, {
        type: 'SELL_BUILDING',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 4,
      });
      expect(badDowngrade.ok).toBe(false);

      // Downgrading 5 -> 0 succeeds, returns 1 Hotel, pays 5 * floor(50 * 0.5) = €125
      const cashBeforeSell = state.players[0].cash;
      state = mustApply(state, {
        type: 'SELL_BUILDING',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 0,
      });
      expect(state.properties[3].buildings).toBe(0);
      expect(state.bank.hotelsAvailable).toBe(1);
      expect(state.players[0].cash).toBe(cashBeforeSell + 125);
    });

    it('returns 4 houses to the Bank when upgrading Level 4 → Level 5, enforces location lock & purchase-turn toggle', () => {
      let state = makeTestGame(
        2,
        { allowBuildOnPurchaseTurn: false },
        { buildings: { houses: 4, hotels: 1 } },
      );

      // Land on tile 3 and buy it
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 2] });
      state = mustApply(state, { type: 'BUY_PROPERTY', playerId: 'p1' });

      // Building on purchase turn is blocked when allowBuildOnPurchaseTurn = false
      const blocked = applyAction(state, {
        type: 'UPGRADE_TILE',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 1,
      });
      expect(blocked.ok).toBe(false);

      // Enable build-on-purchase-turn in a fresh test to verify 0->4->5 piece exchange & location lock
      let state2 = makeTestGame(
        2,
        { allowBuildOnPurchaseTurn: true },
        { buildings: { houses: 4, hotels: 1 } },
      );
      // Give p1 tile 1 as well (without standing on it)
      state2.properties[1].ownerId = 'p1';

      state2 = mustApply(state2, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 2] });
      state2 = mustApply(state2, { type: 'BUY_PROPERTY', playerId: 'p1' });

      // Color set bonus retained on unimproved streets: tile 3 base rent is €4 -> doubled to €8
      expect(calculateRent(state2, 3, 3)).toBe(8);
      expect(calculateRent(state2, 1, 3)).toBe(4);

      // Location-lock: cannot build on tile 1 while standing on tile 3
      const wrongTile = applyAction(state2, {
        type: 'UPGRADE_TILE',
        playerId: 'p1',
        tileId: 1,
        targetLevel: 1,
      });
      expect(wrongTile.ok).toBe(false);

      // Upgrade tile 3 from 0 -> 4 (takes all 4 houses from Bank)
      state2 = mustApply(state2, {
        type: 'UPGRADE_TILE',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 4,
      });
      expect(state2.bank.housesAvailable).toBe(0);
      expect(state2.bank.hotelsAvailable).toBe(1);

      // Upgrade tile 3 from 4 -> 5 (returns 4 houses to Bank, consumes 1 Hotel)
      state2 = mustApply(state2, {
        type: 'UPGRADE_TILE',
        playerId: 'p1',
        tileId: 3,
        targetLevel: 5,
      });
      expect(state2.properties[3].buildings).toBe(5);
      expect(state2.bank.housesAvailable).toBe(4);
      expect(state2.bank.hotelsAvailable).toBe(0);
    });
  });

  describe('Proof 2: Bank-Backed Stock Market 100% Solvency Under Simultaneous Liquidation', () => {
    it('keeps sharePrice flat on buys and NEVER drops marketBackingPool below €0 when all players liquidate 100%', () => {
      let state = makeTestGame(4);

      // Turn 1: p1 buys €1,000 of shares -> sharePrice stays flat
      const priceBeforeBuy = calculateSharePrice(state);
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p1', euroAmount: 1000 });
      expect(calculateSharePrice(state)).toBeCloseTo(priceBeforeBuy, 10);

      // Advance through all 4 players buying shares + buying properties (inflows raising sharePrice)
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 2] }); // tile 3
      state = mustApply(state, { type: 'BUY_PROPERTY', playerId: 'p1' }); // €60 inflow -> raises price
      expect(calculateSharePrice(state)).toBeGreaterThan(priceBeforeBuy);
      state = mustApply(state, { type: 'END_TURN', playerId: 'p1' });

      // p2 invests €1,200 (leaves €300 to buy €200 station)
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p2', euroAmount: 1200 });
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p2' }, { forcedDice: [2, 3] }); // tile 5 Station
      state = mustApply(state, { type: 'BUY_PROPERTY', playerId: 'p2' }); // €200 inflow
      state = mustApply(state, { type: 'END_TURN', playerId: 'p2' });

      // p3 invests €1,200 (leaves €300 to pay €200 tax)
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p3', euroAmount: 1200 });
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p3' }, { forcedDice: [1, 3] }); // tile 4 Tax €200
      // Tax paid automatically
      state = mustApply(state, { type: 'END_TURN', playerId: 'p3' });

      // p4 invests €1,500
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p4', euroAmount: 1500 });
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p4' }, { forcedDice: [1, 5] }); // tile 6
      state = mustApply(state, { type: 'DECLINE_PROPERTY', playerId: 'p4' });

      // Stress marketBackingPool down to a tiny amount (€37) while preserving exact total cash supply
      const shrinkPool = state.bank.marketBackingPool - 37;
      state.bank.marketBackingPool -= shrinkPool;
      state.bank.operatingReserve += shrinkPool;
      expect(state.bank.marketBackingPool).toBe(37);

      // Now ALL 4 players liquidate 100% of their shares one after another!
      state = mustApply(state, { type: 'SELL_SHARES', playerId: 'p4', sellAll: true });
      expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
      state = mustApply(state, { type: 'END_TURN', playerId: 'p4' });

      state = mustApply(state, { type: 'SELL_SHARES', playerId: 'p1', sellAll: true });
      expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 3] });
      if (state.phase === 'AWAITING_BUY_DECISION') {
        state = mustApply(state, { type: 'DECLINE_PROPERTY', playerId: 'p1' });
      }
      state = mustApply(state, { type: 'END_TURN', playerId: 'p1' });

      state = mustApply(state, { type: 'SELL_SHARES', playerId: 'p2', sellAll: true });
      expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p2' }, { forcedDice: [1, 2] });
      if (state.phase === 'AWAITING_BUY_DECISION') {
        state = mustApply(state, { type: 'DECLINE_PROPERTY', playerId: 'p2' });
      }
      state = mustApply(state, { type: 'END_TURN', playerId: 'p2' });

      state = mustApply(state, { type: 'SELL_SHARES', playerId: 'p3', sellAll: true });
      expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);

      // Every single player now owns 0 shares, Bank still has >= 0 in marketBackingPool
      expect(state.players.every((p) => p.shares === 0)).toBe(true);
      expect(state.bank.marketBackingPool).toBeGreaterThan(0);
    });

    it('survives 100 randomized buy/inflow/outflow/liquidation cycles with zero solvency violations', () => {
      let state = makeTestGame(4);
      // Give each player plenty of cash from operatingReserve (preserving total supply)
      for (const p of state.players) {
        state.bank.operatingReserve -= 2000;
        p.cash += 2000;
      }

      for (let cycle = 0; cycle < 100; cycle++) {
        const activePlayer = state.players[state.currentPlayerIndex];
        // Keep a €300 cash cushion so all 4 players stay active for the final simultaneous 100% liquidation
        const spareCash = Math.max(0, activePlayer.cash - 300);
        const invest = Math.min(spareCash, 100 + ((cycle * 73) % 900));
        if (invest > 0 && calculateSharePrice(state) > 0) {
          state = mustApply(state, {
            type: 'BUY_SHARES',
            playerId: activePlayer.id,
            euroAmount: invest,
          });
        }

        // Every 10 cycles, liquidate current player's full stake
        if (cycle % 10 === 9 && activePlayer.shares > 0) {
          state = mustApply(state, {
            type: 'SELL_SHARES',
            playerId: activePlayer.id,
            sellAll: true,
          });
        }

        // Roll and finish turn cleanly
        state = mustApply(state, { type: 'ROLL_DICE', playerId: activePlayer.id }, { forcedDice: [1, 2] });
        if (state.phase === 'AWAITING_BUY_DECISION') {
          state = mustApply(state, { type: 'DECLINE_PROPERTY', playerId: activePlayer.id });
        }
        while (state.phase === 'DEBT_RESOLUTION') {
          const debtorId = state.pendingDebts[0].debtorId;
          const debtor = state.players.find((p) => p.id === debtorId)!;
          if (debtor.shares > 0) {
            state = mustApply(state, { type: 'SELL_SHARES', playerId: debtorId, sellAll: true });
          }
          if (state.pendingDebts[0] && debtor.cash >= state.pendingDebts[0].amount) {
            state = mustApply(state, { type: 'PAY_DEBT', playerId: debtorId });
          } else {
            state = mustApply(state, { type: 'DECLARE_BANKRUPTCY', playerId: debtorId });
          }
        }
        if (state.phase === 'GAME_OVER') break;
        if (state.phase === 'POST_ROLL') {
          state = mustApply(state, { type: 'END_TURN', playerId: activePlayer.id });
        }
      }

      // Final full liquidation sweep for every player
      for (let i = 0; i < state.players.length; i++) {
        if (state.phase === 'GAME_OVER') break;
        const active = state.players[state.currentPlayerIndex];
        if (active.shares > 0) {
          state = mustApply(state, { type: 'SELL_SHARES', playerId: active.id, sellAll: true });
        }
        expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
        state = mustApply(state, { type: 'ROLL_DICE', playerId: active.id }, { forcedDice: [2, 3] });
        if (state.phase === 'AWAITING_BUY_DECISION') {
          state = mustApply(state, { type: 'DECLINE_PROPERTY', playerId: active.id });
        }
        while (state.phase === 'DEBT_RESOLUTION') {
          const debtorId = state.pendingDebts[0].debtorId;
          const debtor = state.players.find((p) => p.id === debtorId)!;
          if (debtor.shares > 0) {
            state = mustApply(state, { type: 'SELL_SHARES', playerId: debtorId, sellAll: true });
          }
          if (state.pendingDebts[0] && debtor.cash >= state.pendingDebts[0].amount) {
            state = mustApply(state, { type: 'PAY_DEBT', playerId: debtorId });
          } else {
            state = mustApply(state, { type: 'DECLARE_BANKRUPTCY', playerId: debtorId });
          }
        }
        if (state.phase === 'POST_ROLL') {
          state = mustApply(state, { type: 'END_TURN', playerId: active.id });
        }
      }
      expect(state.players.every((p) => p.shares === 0)).toBe(true);
      expect(state.bank.marketBackingPool).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Proof 3: Anti-Exploit Isolation on Bank Loan Borrow/Repay Loops', () => {
    it('isolates principal 100% to operatingReserve and makes borrow-repay stock pumping strictly unprofitable', () => {
      let state = makeTestGame(2);

      // Give p1 Zurich Bahnhofstrasse (€400) + Paris Champs-Elysees (€350) => creditLimit = €750
      state.properties[39].ownerId = 'p1';
      state.properties[37].ownerId = 'p1';
      expect(calculateCreditLimit(state, 'p1')).toBe(750);

      // p1 invests almost all cash into shares first to try to capture maximum stock upside
      const initialCash = state.players[0].cash; // €1,500
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p1', euroAmount: 1400 });

      const poolBeforeLoan = state.bank.marketBackingPool;
      const opBeforeLoan = state.bank.operatingReserve;
      const priceBeforeLoan = calculateSharePrice(state);

      // Borrow €750 (100% from operatingReserve, +€75 flat interest)
      state = mustApply(state, { type: 'TAKE_BANK_LOAN', playerId: 'p1', principal: 750 });
      expect(state.bank.operatingReserve).toBe(opBeforeLoan - 750);
      expect(state.bank.marketBackingPool).toBe(poolBeforeLoan); // Unchanged!
      expect(calculateSharePrice(state)).toBeCloseTo(priceBeforeLoan, 10);
      expect(state.players[0].bankPrincipalOwed).toBe(750);
      expect(state.players[0].bankInterestOwed).toBe(75);

      // Repay ONLY the €75 interest first -> 50/50 split (€37 to market, €38 to operating)
      state = mustApply(state, { type: 'REPAY_BANK_LOAN', playerId: 'p1', amount: 75 });
      expect(state.players[0].bankInterestOwed).toBe(0);
      expect(state.players[0].bankPrincipalOwed).toBe(750);
      expect(state.bank.marketBackingPool).toBe(poolBeforeLoan + 37);

      // Now repay the full €750 principal -> 100% to operatingReserve, €0 to marketBackingPool!
      const poolBeforePrincipal = state.bank.marketBackingPool;
      const opBeforePrincipal = state.bank.operatingReserve;
      const priceBeforePrincipal = calculateSharePrice(state);

      state = mustApply(state, { type: 'REPAY_BANK_LOAN', playerId: 'p1', amount: 750 });
      expect(state.players[0].bankPrincipalOwed).toBe(0);
      expect(state.bank.operatingReserve).toBe(opBeforePrincipal + 750);
      expect(state.bank.marketBackingPool).toBe(poolBeforePrincipal); // €0 added!
      expect(calculateSharePrice(state)).toBeCloseTo(priceBeforePrincipal, 10);

      // Now p1 sells 100% of shares to check if they made a profit from the loop
      state = mustApply(state, { type: 'SELL_SHARES', playerId: 'p1', sellAll: true });
      const finalCash = state.players[0].cash;

      // Exploiter strictly LOST money (paid €75 interest, market only got €37, and anchor shares dilute their cut)
      expect(finalCash).toBeLessThan(initialCash);
      expect(initialCash - finalCash).toBeGreaterThanOrEqual(50);
    });
  });

  describe('Proof 4: Collateral Stripping, P2P Loans, Debt Rescue, & Final Net Worth Formula', () => {
    it('reduces availableCredit cleanly on collateral stripping without forced repayment and computes exact netWorth', () => {
      let state = makeTestGame(3, { bankBuybackRate: 0.5, endTrigger: { type: 'turnLimit', maxRounds: 1 } });

      // Give p1 tile 39 (€400) and tile 37 (€350) -> creditLimit = €750
      state.properties[39].ownerId = 'p1';
      state.properties[37].ownerId = 'p1';

      // p1 borrows €600 (principal €600, interest €60)
      state = mustApply(state, { type: 'TAKE_BANK_LOAN', playerId: 'p1', principal: 600 });
      expect(calculateAvailableCredit(state, 'p1')).toBe(150);

      // Collateral strip #1: p1 sells unimproved tile 39 (€400) back to Bank at 50% (€200)
      const p1CashBeforeBuyback = state.players[0].cash;
      state = mustApply(state, { type: 'SELL_DEED_TO_BANK', playerId: 'p1', tileId: 39 });
      expect(state.properties[39].ownerId).toBeNull();
      expect(state.players[0].cash).toBe(p1CashBeforeBuyback + 200);

      // Credit limit drops to €350 while principal owed is still €600 -> NO forced repayment, availableCredit = €0!
      expect(calculateCreditLimit(state, 'p1')).toBe(350);
      expect(state.players[0].bankPrincipalOwed).toBe(600);
      expect(calculateAvailableCredit(state, 'p1')).toBe(0);

      // Attempting to borrow €1 more fails cleanly
      const blockedLoan = applyAction(state, { type: 'TAKE_BANK_LOAN', playerId: 'p1', principal: 1 });
      expect(blockedLoan.ok).toBe(false);

      // Collateral strip #2: p1 trades tile 37 (€350) to p2 for €100 cash
      state = mustApply(state, {
        type: 'OFFER_TRADE',
        fromPlayerId: 'p1',
        toPlayerId: 'p2',
        offerCash: 0,
        requestCash: 100,
        offerTileIds: [37],
        requestTileIds: [],
      });
      const tradeId = state.pendingTrades[0].id;
      state = mustApply(state, { type: 'RESPOND_TRADE', playerId: 'p2', tradeId, accept: true });
      expect(state.properties[37].ownerId).toBe('p2');
      expect(calculateCreditLimit(state, 'p1')).toBe(0);
      expect(calculateAvailableCredit(state, 'p1')).toBe(0);

      // P2P 0% loan: p2 lends €300 to p3
      state = mustApply(state, {
        type: 'OFFER_P2P_LOAN',
        lenderId: 'p2',
        borrowerId: 'p3',
        amount: 300,
      });
      const offerId = state.pendingP2POffers[0].id;
      state = mustApply(state, { type: 'RESPOND_P2P_LOAN', playerId: 'p3', offerId, accept: true });
      expect(state.p2pLoans).toHaveLength(1);
      expect(state.p2pLoans[0].remainingAmount).toBe(300);

      // p1 buys €500 of shares so shareValue enters netWorth formula too
      state = mustApply(state, { type: 'BUY_SHARES', playerId: 'p1', euroAmount: 500 });

      // Verify exact Net Worth formula for every player:
      // netWorth = cash + floor(shares * sharePrice) + ownedTile.price + buildings*houseCost - (principal + interest) + netP2PBalance
      const sharePrice = calculateSharePrice(state);
      const p1 = state.players[0];
      const expectedP1NetWorth =
        p1.cash + Math.floor(p1.shares * sharePrice) + 0 + 0 - (600 + 60) + 0;
      expect(calculateNetWorth(state, 'p1')).toBe(expectedP1NetWorth);

      const p2 = state.players[1];
      // p2 owns tile 37 (€350) and is owed €300 P2P (+300)
      expect(calculateNetWorth(state, 'p2')).toBe(p2.cash + 350 + 300);

      const p3 = state.players[2];
      // p3 owes €300 P2P (-300)
      expect(calculateNetWorth(state, 'p3')).toBe(p3.cash - 300);
    });

    it('writes off unpaid P2P loans on borrower bankruptcy and resolves Debt Rescue + First Bankruptcy trigger', () => {
      let state = makeTestGame(3, { endTrigger: { type: 'firstBankruptcy' } });

      // p2 owns tile 39 (Zurich Bahnhofstrasse) with a Hotel (rent €2,000)
      state.properties[39].ownerId = 'p2';
      state.properties[39].buildings = 5;
      state.bank.hotelsAvailable -= 1;

      // p3 lends €200 P2P to p1 (0% interest)
      state = mustApply(state, {
        type: 'OFFER_P2P_LOAN',
        lenderId: 'p3',
        borrowerId: 'p1',
        amount: 200,
      });
      state = mustApply(state, {
        type: 'RESPOND_P2P_LOAN',
        playerId: 'p1',
        offerId: state.pendingP2POffers[0].id,
        accept: true,
      });
      expect(state.p2pLoans).toHaveLength(1);

      // Position p1 at tile 37 so rolling 1+1=2 lands on tile 39 (€2,000 rent > p1's €1,700 cash)
      state.players[0].position = 37;
      state = mustApply(state, { type: 'ROLL_DICE', playerId: 'p1' }, { forcedDice: [1, 1] });
      expect(state.phase).toBe('DEBT_RESOLUTION');

      // Guided Debt Rescue summary accurately shows €300 shortfall
      const rescue = getDebtRescueSummary(state);
      expect(rescue).not.toBeNull();
      expect(rescue!.debtAmount).toBe(2000);
      expect(rescue!.currentCash).toBe(1700);
      expect(rescue!.shortfall).toBe(300);
      expect(rescue!.canPayNow).toBe(false);

      // p1 declares bankruptcy to p2
      state = mustApply(state, { type: 'DECLARE_BANKRUPTCY', playerId: 'p1' });

      // P2P loan owed by p1 to p3 is written off (p3 absorbs default risk!)
      expect(state.p2pLoans).toHaveLength(0);
      // First Bankruptcy end trigger immediately finishes the game
      expect(state.phase).toBe('GAME_OVER');
      expect(state.winnerId).toBe('p2');
      expect(state.finalRankings).not.toBeNull();
    });

    it('breaks netWorth ties by highest liquid cash, then lowest totalBankDebt', () => {
      const state = makeTestGame(3);
      // Engineer identical netWorth (€1,500) across all 3 players:
      // p1: cash €1,500, bankDebt €0 -> netWorth 1500
      // p2: cash €1,500, tile €110 + bankDebt €110 -> netWorth 1500 (same cash, higher debt!)
      // p3: cash €1,300, tile €200, bankDebt €0 -> netWorth 1500 (lower cash)
      state.players[0].cash = 1500;

      state.players[1].cash = 1500;
      state.properties[6].ownerId = 'p2'; // €100
      state.players[1].bankPrincipalOwed = 90;
      state.players[1].bankInterestOwed = 10; // totalBankDebt 100 -> netWorth 1500

      state.players[2].cash = 1300;
      state.properties[5].ownerId = 'p3'; // €200 -> netWorth 1500

      const rankings = rankPlayers(state);
      expect(rankings.map((r) => r.playerId)).toEqual(['p1', 'p2', 'p3']);
    });

    it('supports timeLimitMinutes trigger deterministically via CHECK_TIME_LIMIT', () => {
      let state = makeTestGame(2, { endTrigger: { type: 'timeLimitMinutes', minutes: 15 } });
      // 14 minutes later: still playing
      state = mustApply(state, { type: 'CHECK_TIME_LIMIT', nowMs: 1_000_000 + 14 * 60_000 });
      expect(state.phase).toBe('PRE_ROLL');

      // 15 minutes later: game ends cleanly
      state = mustApply(state, { type: 'CHECK_TIME_LIMIT', nowMs: 1_000_000 + 15 * 60_000 });
      expect(state.phase).toBe('GAME_OVER');
      expect(state.winnerId).not.toBeNull();
    });
  });
});
