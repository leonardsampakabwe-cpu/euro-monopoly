# Euro Monopoly: Rules and Invariants

This file is the single source of truth for the game. Code and tests must match it.
Rules marked **[Added]** fill a gap in the original brief. Everything else comes from the brief.

---

## 1. Architecture

- **Frontend:** React, Vite, TypeScript and Tailwind CSS. The board is drawn in code (CSS Grid / SVG).
- **Engine:** `src/engine/` is a pure, deterministic TypeScript state machine. It never imports React, networking, the clock or `Math.random`. Dice rolls and shuffles come from a seed kept in the game state, and the current time is passed in.
- **Server:** Node.js and Socket.IO. It validates every action and is the only authority on game state.
- **Data:** tiles, cards and money live in `data/board.json`, `data/cards.json` and `data/bank.json`. They are checked on load by `src/data/schema.ts`. No tile, card or money amount is hardcoded in logic.

## 2. Money

- The currency is the Euro (€). Cash, prices, loans and payouts are always whole numbers. Only share counts and the share price can be fractions.
- The starting supply is the sum of `value × count` over all notes in `data/bank.json`. The current standard set has 30 of each note (€1, €5, €10, €20, €50, €100, €500), **€20,580** in total.
- Each player starts with €1,500. 2 to 8 players.
- The supply of houses (32) and hotels (12) is strictly limited.

### 2.1 The two Bank buckets

After starting cash is dealt, the remaining Bank cash is split:

- `operatingReserve`: 90%
- `marketBackingPool`: 10%, rounded down. **[Added]** The odd euro goes to `operatingReserve`.

### 2.2 Money coming in

Property purchases, auction wins, building costs, taxes, card fines, jail fines and loan **interest** are split 50% to `operatingReserve` and 50% to `marketBackingPool`.
**[Added]** On odd amounts, the extra €1 goes to `operatingReserve`.

### 2.3 Money going out

GO, card rewards, building sell-backs and deed sell-backs are paid from `operatingReserve` first, then from `marketBackingPool`.

### 2.4 GO money never runs out **[Added]**

Passing or landing on GO always pays the full €200. Two rules guarantee this:

1. **GO is protected from loans.** `goReserve = goSalary × number of active players`. Loans can never take `operatingReserve` below this amount.
2. **The Bank prints as a last resort.** If both buckets together cannot cover a GO payment, the Bank issues exactly the missing amount and adds it to `bank.emergencyIssued`.

GO is the **only** payment that may create new money. If the Bank cannot fully cover any other payout, it pays what it has left. The player is warned before confirming a sell-back that would be paid short.

### 2.5 Cash invariant

At all times:

```
sum(player.cash) + operatingReserve + marketBackingPool = startingSupply + emergencyIssued
```

No bucket and no player's cash is ever negative.

## 3. Building at any time (decided by the game owner)

- A full color group is **not** needed to build.
- A player may build on any street they own, at any time: on their own turn, on someone else's turn, and wherever their piece stands. If `allowBuildOnPurchaseTurn` is off, they must wait until the turn in which they got the street is over.
- They may upgrade by any number of levels at once, up to level 5.
  - Levels 1 to 4 are 1 to 4 houses. Level 5 is a hotel.
  - Each level costs `houseCost`. Going from 0 to 5 costs `5 × houseCost`, uses 1 hotel and needs 0 houses.
  - Going from level 1–4 to level 5 returns that tile's houses to the Bank and uses 1 hotel.
- **[Added]** Two limits keep the money right. A player who owes money must pay it before they build. The highest bidder in an auction must keep the money for their bid.
- There is no even-building rule. Each tile goes up and down independently.
- Selling buildings pays `floor(houseCost × 0.5)` per level. It is allowed on your turn or during a debt check, wherever you stand.
- **[Added]** Selling down from a hotel to level 1–4 needs that many houses in the Bank. If they are not there, the player must sell down to a level the Bank can supply, or to 0.
- Owning a full color group doubles the base rent on its level 0 tiles.

## 4. Stock market

- 100 `bankAnchorShares` are created at the start and can never be sold.
- `totalShares = bankAnchorShares + sum(playerShares)`
- `sharePrice = marketBackingPool / totalShares`
- **Buying** with a whole amount `X`: `X` moves from the player to `marketBackingPool`, and the player gets `X / sharePrice` shares. The price does not change.
- **Selling** `S` shares: the player gets `floor(S × sharePrice)` and the shares are destroyed. The remainder stays in the pool. **[Added]** The payout is also capped at the pool balance, to guard against decimal rounding. A tiny correction (0.000000001) keeps decimal noise from costing a player €1, so buying and selling straight away returns the same money.
- **[Added]** Shares worth less than €1 in total cannot be sold.
- Players may buy and sell at any time, also on someone else's turn (decided by the game owner). **[Added]** Buying has the same two limits as building: pay what you owe first, and keep the money for a highest bid. Selling is always allowed.
- **[Added]** Buying is paused while `marketBackingPool` is €0, because the price would be zero. It reopens when money flows back in.

**Solvency invariant:** if all players sell all their shares, in any order, every payout is made in full and `marketBackingPool` never drops below €0.

## 5. Bank loans (10% flat, no deadline)

- `creditLimit` = sum of `price` for all properties the player owns.
- `availableCredit = max(0, creditLimit - bankPrincipalOwed)`
- The most a player can borrow is `min(availableCredit, max(0, operatingReserve - goReserve))`.
- Loans are paid 100% from `operatingReserve`, never from `marketBackingPool`.
- `interestFee = ceil(principal × 0.10)` is added to `bankInterestOwed` immediately.
- Players may borrow and repay at any time, also on someone else's turn (decided by the game owner). **[Added]** Repaying has the same two limits as building: pay what you owe first, and keep the money for a highest bid. Borrowing is always allowed, up to the limit above.
- Repayments pay interest first, then principal.
  - Interest is Bank income, split 50/50.
  - Principal goes 100% back to `operatingReserve`, so loans cannot be used to push up the share price.
- Players may trade away or sell the properties behind a loan. No repayment is forced; `availableCredit` simply drops to 0.
- **Deed sell-back:** a property with no buildings can be sold to the Bank for `floor(price × bankBuybackRate)`. It becomes unowned again.
  - **[Added]** `bankBuybackRate` can be set from 0 to **0.50**. Above that, a large shareholder could profit by buying and reselling the same deed.
- Classic mortgages are off (`allowClassicMortgage: false`).

## 6. Player-to-player loans (0%, no deadline)

- Any player may offer a whole amount to another player. Both must agree, and the lender must have the cash.
- Loans are stored in `p2pLoans` as `{ id, lenderId, borrowerId, remainingAmount, collateralTileId }`.
- The borrower may repay any part at any time, with the same two limits as repaying the Bank.

### 6.1 Secured loans (approved extra)

- A loan can name one property the borrower owns as a guarantee (`collateralTileId`).
- Until the loan is fully repaid, that property cannot be sold, traded or promised to anyone else. Its owner still collects rent and may build on it. It still counts towards their Bank credit limit.
- If the borrower goes bankrupt, the lender gets the property, without buildings, and the rest of the loan is written off.

## 7. Trades

- Players may trade cash, properties and Get Out of Jail Free cards. Both must agree.
- **[Added]** Buildings stay on a property when it is traded, since every tile is independent.
- **[Added]** Loan and trade offers can be made at any time except during an auction or while the Bank is asking who joins one. They are checked again when accepted, and they expire when the turn ends. A new offer replaces your earlier one of the same kind to the same player.

## 8. Debt and bankruptcy

- A player who owes more than their cash enters a **debt check**. They may sell shares, buildings or deeds, borrow from the Bank, or agree loans and trades with other players.
- **[Added]** During a debt check, the debtor cannot lend money, repay loans, build or buy shares, and can only make trades that bring in cash. If several players owe money at once, none of them can build or buy shares until they have paid. Everyone else can.
- **[Added]** Rescue options (approved extra): the engine lists every way the player can raise cash alone and the most it adds up to. Bankruptcy is refused while that total covers the debt, so nobody goes bankrupt by missing an option. On the same screen they can ask another player for exactly what is missing, and online the others can offer it.
- If they still cannot pay, they are bankrupt. **[Added]** Then, in this order:
  1. Their shares and buildings are sold to the Bank at normal rates.
  2. Lenders of secured loans take the promised properties. All other player loans **they owe** are written off, and the lender takes the loss.
  3. **If they owed a player:** that player gets their cash, properties and jail cards, and takes over loans owed **to** them. If the new owner is the borrower, that loan is cancelled.
  4. **If they owed the Bank:** their cash goes to the Bank as income, their properties become unowned, their jail cards return to the decks, and loans owed **to** them are cancelled.
  5. Any debt they still owe the Bank is written off.

### 8.1 Players who leave (approved by the game owner)

- In an online game, the host can remove a player who is **offline**, at any moment. While the host is offline, the first connected player stands in for them. The host gets the role back on return.
- The removed player is out for good and cannot come back into that game. They are treated as bankrupt (the numbered steps in section 8): to the Bank, or to the player they owe at that moment. So lenders of secured loans get the promised properties, and loans other players owe them are cancelled unless a player takes them over.
- A debt that someone owed **to** the removed player at that moment is cancelled.
- If it was their turn, the turn passes on. A purchase or auction in that turn stops, and the property stays unowned.
- If they were bidding in someone else's auction, it goes on without them. If they had the highest bid, the auction starts again. If only two players are left, it stops and the property stays unowned.
- A removal does not count for `firstBankruptcy`. If only one player is left, the game ends and that player wins.

## 9. Standard rules used where the brief is silent **[Added]**

- **Doubles** (decided by the game owner): you do not move. You stay on your tile, nothing happens there, and you roll again. The first roll without doubles moves you, by that roll only. A third doubles in a row sends you straight to jail.
- **Unowned property:** buy it at its price. If you decline, it is auctioned to the other players. Bidding goes round the table from the next player. Bids start at €1, and a player who passes is out.
  - The player who sends a property to auction cannot bid on it (decided by the game owner).
  - With only two players left in the game there are no auctions (decided by the game owner). A property that is not bought stays with the Bank at its full price, until someone lands on it.
- **[Added] Auctions of the Bank** (asked for by the game owner). Later in the game, the Bank sometimes auctions a property that nobody owns.
  - It can happen when a new round starts, from round 10. In a shorter game it starts sooner: after a third of the rounds or of the time. Each round has a 35% chance. The property is picked at random.
  - Everyone is asked at the same time and either joins or skips, including the player whose turn it is. Joining takes enough cash for the first bid. Players can borrow or sell shares first.
  - Nobody can be alone in an auction. With fewer than two players, or if only one is left before anyone has bid, there is no sale. The Bank only offers what at least two players can pay for.
  - The first bid is at least the full price on the board, so nobody gets a property cheaply to trade it on. Real Monopoly has no such minimum: there, bidding can start at any price.
  - It also works with two players, because both can join. When it is over, the round starts as usual.
  - Online, a player who has been offline for 20 seconds skips it once everyone else has answered.
  - The numbers are in `data/bank.json` under `bankAuctions`.
- **Stations:** rent is €25, €50, €100 or €200 for 1 to 4 owned.
- **Utilities:** rent is 4 × the dice with one owned, 10 × with both.
- **Jail** (decided by the game owner): on your turn you have three chances to roll doubles. Before each roll you can also pay €50 or use a Get Out of Jail Free card. After three rolls without doubles you have to pay €50. Doubles, the €50 and the card all do the same: they only get you out. You stay on the jail tile, do not roll again, and move on your next turn. You still collect rent, and you do not collect GO on the way in.
- **Taxes:** Income Tax is a flat €200 and Luxury Tax is €100.
- **Free Parking:** nothing happens.
- **Cards:** drawn from the top and returned to the bottom. A Get Out of Jail Free card stays with the player until it is used. It works once, and then goes back to the bottom of its own deck. Until then its owner can sell it to another player at any price (section 7).

## 10. Game end and winner

End trigger, chosen in the lobby: `turnLimit`, `timeLimitMinutes`, `firstBankruptcy` or `lastPlayerStanding`.
**[Added]** When a turn or time limit is reached, the current round is finished first, so everyone gets the same number of turns.

```
totalBankDebt = bankPrincipalOwed + bankInterestOwed
netP2PBalance = loans owed to the player - loans the player owes
netWorth = cash
         + floor(shares × sharePrice)
         + sum(price of owned properties)
         + sum(building levels × houseCost)
         - totalBankDebt
         + netP2PBalance
```

The highest `netWorth` wins. Ties are broken by the most cash, then the lowest `totalBankDebt`. In `lastPlayerStanding`, the last player left wins. **[Added]** Players still tied share the win. Bankrupt players cannot win.

The same ranking is shown during the game, and opening a player shows what their net worth is made of. The final score shows this for everyone, with the reason the game ended. A timed game shows the time left. Online, that follows the server's clock, so it is the same on every screen.

## 11. Lobby defaults

| Setting | Default | Allowed |
|---|---|---|
| End trigger | `turnLimit`, 30 rounds | any trigger in section 10 |
| `bankBuybackRate` | 0.50 | 0 to 0.50 |
| `allowBuildOnPurchaseTurn` | true | true / false |
| `allowClassicMortgage` | false | false (not built) |

Before the game starts, each player can change their name and pick a piece and a color. No two players can have the same one, and anyone who does not pick gets a free one. None of this changes the rules.

- **Pieces:** ship, penguin, rider on a horse, car, sleigh, rocket, hot-air balloon and T. rex.
- **Colors:** red, blue, green, orange, purple, teal, pink and brown.

This page also shows where all the money will be at the start (section 2).

## 12. Approved extras

- **Secured player loans:** section 6.1.
- **History:** everything that happens is recorded as one line, such as "Anna bought Paris for €400". If it moved the share price by 1 cent or more, the line says how far. The latest 200 lines are kept.
- **Rescue screen:** section 8.
- **From the first version of the game on GitHub** (merged at the game owner's request): the full history, the ranking during the game, the countdown, the detailed final score, the money at the start, colors and new names in the waiting room, asking for a loan on the rescue screen, a famous street for each city, and the hosting files. Where the two versions had different rules, the rules in this file count.

Any other new rule, mechanic or major feature needs a clear "yes" from the game owner first.
