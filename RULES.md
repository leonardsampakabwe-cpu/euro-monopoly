# Custom Multiplayer Euro Monopoly — Official Rules & Specification

> This document is the single source of truth for game rules, mathematical invariants, data schemas, and architecture. Every engine rule, unit test, UI flow, and multiplayer validator must strictly enforce this specification.

---

## 1. Architecture & Tech Stack

- **Frontend:** React + Vite + TypeScript + Tailwind CSS. The board is rendered dynamically in code (CSS Grid / SVG) so property ownership, buildings, animated tokens, and tooltips scale cleanly across viewports.
- **Pure Game Engine (`src/engine/`):** Deterministic TypeScript state machine completely decoupled from React, browser APIs, and networking. The exact same engine powers unit tests, local hotseat play, and the authoritative multiplayer server.
- **Authoritative Multiplayer Backend (`server/` — Phase 3):** Node.js + Socket.IO server with room codes, lobby configuration, turn validation, and automatic reconnection.
- **Data-Driven Configuration (`data/`):** All board tiles (`data/board.json`), Chance & Community Chest cards (`data/cards.json`), and Euro currency/building pools (`data/bank.json`) live in JSON files and are injected into the engine at startup—never hardcoded into engine logic.

---

## 2. Core Economy & Finite Conservation Rules

1. **Currency:** Euro (`€`). All cash balances, prices, rents, loans, repayments, and payouts are **strict integers** (except player share counts and `sharePrice`, which are floating-point internally and displayed to 2 decimal places).
2. **Finite Money Supply:**
   - Total Bank cash at game start is computed directly by summing `denomination * count` across all Euro bills in `data/bank.json`.
   - Money is **never conjured out of thin air**. At every point in the game:
     `sum(all player.cash) + bank.operatingReserve + bank.marketBackingPool === initialTotalCashSupply`.
   - If the Bank cannot fully fund an outflow from `operatingReserve + marketBackingPool`, the Bank pays only what remains (capping outflows at available Bank reserves).
3. **Finite Building Supply:**
   - Total houses and hotels are strictly capped by `data/bank.json` (e.g., `32` houses, `12` hotels).
   - Pieces on the board plus pieces in the Bank always equal the starting pool counts.

---

## 3. Twist 1 — Independent Build-Where-You-Land

- **No Monopoly Required:** Players do **not** need to own a full color group to construct houses or hotels on a street.
- **Location-Locked Building:** A player may only build on the specific street tile they are **currently standing on** during their turn.
  - Configurable lobby flag: `allowBuildOnPurchaseTurn` (default: `true`), allowing upgrades immediately on the same turn the property is purchased as well as on future landings.
- **Up to a Hotel in One Landing:** On a single landing, a player may upgrade that tile from `currentLevel` to any `targetLevel` (`currentLevel < targetLevel <= 5`) if they have enough cash and the Bank has the required pieces:
  - Levels `1–4` = 1 to 4 houses; Level `5` = 1 Hotel.
  - **Direct `0 → 5` upgrade:** Costs `5 * houseCost`, requires `1` Hotel from the Bank, and requires `0` houses.
  - **General upgrade to Level `1–4`:** Costs `(targetLevel - currentLevel) * houseCost`, requires `(targetLevel - currentLevel)` houses from the Bank.
  - **General upgrade to Level `5` (Hotel):** Costs `(5 - currentLevel) * houseCost`, requires `1` Hotel from the Bank, and returns `currentLevel` houses (`0–4`) to the Bank.
- **No Even-Building Rule:** Every street upgrades and downgrades completely independently of other streets in its color group.
- **Selling Buildings:**
  - Players may sell buildings on any of their owned streets during their turn or during a debt check.
  - Selling returns `Math.floor(houseCost * 0.5)` per level sold, paid out of the Bank's Operating Reserve (falling back to `marketBackingPool` only if `operatingReserve` is insufficient).
  - Downgrading from Level `5` (Hotel) to Level `L` (`1–4`) returns `1` Hotel and takes `L` houses from the Bank (only permitted if the Bank has at least `L` houses). Downgrading from Level `5` directly to Level `0` returns `1` Hotel and requires `0` houses.
- **Color Set Bonus Retained:** Owning all properties in a color group still **doubles the base rent** on any unimproved (`level === 0`) street in that group.

---

## 4. Twist 2 — Bank-Backed Stock Market (Guaranteed 100% Solvency)

### 4.1 Two Bank Cash Buckets
After dealing starting cash (`startingCashPerPlayer`) to every player from the finite Bank supply, the remaining Bank cash `R` is split cleanly into two integer buckets:
- `marketBackingPool = Math.floor(R * 0.10)` (10% of remaining Bank cash)
- `operatingReserve = R - marketBackingPool` (90% of remaining Bank cash)

### 4.2 Anchor Shares & Share Price
- At game start, the Bank mints **`100` non-redeemable `bankAnchorShares`**.
- `totalShares = bankAnchorShares + sum(all player.shares)`
- `sharePrice = marketBackingPool / totalShares`

### 4.3 Buying Shares
- A player invests an integer Euro amount `X` (`1 <= X <= player.cash`), provided `sharePrice > 0`.
- `X` moves directly from `player.cash` into `bank.marketBackingPool`.
- Player receives `newShares = X / sharePrice` (stored as float, displayed to 2 decimals).
- Because `(marketBackingPool + X) / (totalShares + X / sharePrice) === sharePrice`, buying shares leaves `sharePrice` flat.

### 4.4 Selling Shares & Solvency Invariant
- A player sells `S` shares (`0 < S <= player.shares`, or "Sell All" where `S = player.shares`).
- `payout = Math.floor(S * sharePrice)` moves from `bank.marketBackingPool` to `player.cash`.
- Fractional Euro remainders stay in `bank.marketBackingPool`.
- `S` is burned from `player.shares`.
- **100% Solvency Invariant:** Because `bankAnchorShares = 100 > 0`, `sum(all player.shares) < totalShares` always holds, and every payout rounds down via `Math.floor`. Therefore, even if every player simultaneously liquidates 100% of their shares, `marketBackingPool` can **never** drop below `€0`.

### 4.5 Gameplay Market Flows
- **Normal Bank Inflows** (property purchases, building costs, taxes, Chance/Community Chest fines, and Bank loan **interest** repayments):
  - Split **50% / 50%** between `operatingReserve` and `marketBackingPool` (raises `sharePrice`).
  - Integer conservation for odd Euro amounts `A`: `toMarket = Math.floor(A / 2)`, `toOperating = A - toMarket`.
- **Bank Outflows** (passing GO, Chance/Community Chest rewards, building sell-backs, property deed sell-backs):
  - Paid from `operatingReserve` first.
  - Only if `operatingReserve` is insufficient is the shortfall drawn from `marketBackingPool` (lowers `sharePrice`).

### 4.6 Trading Window
- Players may buy or sell shares on their turn before ending their turn.
- Players may liquidate shares during a debt/rent check to avoid bankruptcy.

---

## 5. Twist 3A — Property-Backed Bank Loans (10% Flat Interest, No Deadline)

- **Credit Limit:**
  - `creditLimit = sum(tile.price)` across all properties the player currently owns (streets, stations/railroads, utilities).
  - `availableCredit = Math.max(0, creditLimit - player.bankPrincipalOwed)`
- **Collateral Stripping Allowed:**
  - Players may freely sell/trade properties to other players, or sell **unimproved (`buildings === 0`)** deeds back to the Bank at `Math.floor(tile.price * bankBuybackRate)` (default `0.50`, configurable in lobby).
  - Doing so immediately recalculates `creditLimit`. If `player.bankPrincipalOwed > creditLimit`, no forced repayment occurs—`availableCredit` simply becomes `0`.
- **Borrowing & 10% Flat Interest:**
  - On their turn or during a debt check, a player may borrow an integer `principal` where `1 <= principal <= Math.min(availableCredit, bank.operatingReserve)`.
  - `principal` is paid **100% from `bank.operatingReserve`** (never from `marketBackingPool`).
  - Flat interest fee is added immediately: `interestFee = Math.ceil(principal * 0.10)`.
  - `player.bankPrincipalOwed += principal`
  - `player.bankInterestOwed += interestFee`
- **Repayment (No Deadline & Anti-Exploit Isolation):**
  - On their turn, a player may repay any integer amount `R` up to `player.bankPrincipalOwed + player.bankInterestOwed`.
  - Repayments always pay **`bankInterestOwed` first**, then **`bankPrincipalOwed`**:
    - **Interest repaid (`interestPaid`):** treated as normal Bank revenue (50% `operatingReserve`, 50% `marketBackingPool`).
    - **Principal repaid (`principalPaid`):** returns **100% to `operatingReserve`** and **0% to `marketBackingPool`**, eliminating wash-borrowing stock-pump exploits.
- **Classic Mortgaging:** Disabled by default (`allowClassicMortgage: false`) since Bank loans and deed sell-back replace it.

---

## 6. Twist 3B — Player-to-Player (P2P) Loans (0% Interest, No Deadline)

- Any player may offer an integer cash loan `X` (`1 <= X <= lender.cash`) to another player.
- Requires mutual acceptance from both lender and borrower.
- Strictly **0% interest** and **no deadline**.
- Recorded in the global `p2pLoans` ledger: `{ id, lenderId, borrowerId, remainingAmount }`.
- The borrower may repay partial or full integer amounts to the lender on their turn.
- **Default Risk:** If a borrower goes bankrupt, all unpaid P2P debts they owe are written off (the lender absorbs the loss). Any P2P loans owed *to* a bankrupt player are handled cleanly during bankruptcy resolution (written off or cleared since the bankrupt player exits).

---

## 7. Standard Movement, Jail, & Bankruptcy Rules

- **Turn Loop:** Roll 2d6 → move clockwise around the 40-tile board → resolve landing (buy unowned property, pay rent, pay tax, draw Chance/Community Chest, Free Parking, Go to Jail) → optional actions (build on current street if owned, trade, buy/sell stock, borrow/repay Bank loans, offer/repay P2P loans, sell buildings/deeds) → end turn.
- **Doubles & Jail:** Rolling doubles grants another roll; 3 consecutive doubles sends the player directly to Jail. Getting out of Jail: roll doubles (up to 3 turns), pay `€50` fine (normal Bank inflow: 50/50 split), or use a "Get Out of Jail Free" card.
- **Passing GO:** Crossing or landing on GO awards `goSalary` (`€200` in placeholder data, defined in `data/bank.json`) from the Bank (outflow).
- **Debt Resolution & Bankruptcy:**
  - When a player owes more than their liquid cash, the game enters a `DEBT_RESOLUTION` state where the debtor can raise funds (liquidate shares, take Bank loans within available credit, sell buildings, sell unimproved deeds back to Bank, or receive P2P loans / trades).
  - If the debtor cannot or chooses not to cover the debt, they declare bankruptcy:
    - Remaining cash and assets transfer to the creditor (if owed to another player, properties transfer at their current unimproved state or buildings liquidated first; if owed to the Bank, properties return unowned to the Bank and remaining cash enters normal Bank inflow).
    - Player's remaining shares are liquidated to `marketBackingPool` -> creditor (if player) or burned/absorbed cleanly so money conservation holds.
    - Unpaid P2P debts owed *by* the bankrupt player are written off.

---

## 8. Game End Triggers & Winner Calculation

- **Configurable Lobby End Triggers:**
  - `turnLimit` (e.g., 30 full rounds)
  - `timeLimitMinutes` (elapsed match clock)
  - `firstBankruptcy` (game ends as soon as any player goes bankrupt)
  - `lastPlayerStanding` (classic elimination until 1 solvent player remains)
- **Final Net Worth Formula:**
  - `totalBankDebt = player.bankPrincipalOwed + player.bankInterestOwed`
  - `netP2PBalance = sum(p2pLoans where lenderId === player.id) - sum(p2pLoans where borrowerId === player.id)`
  - `netWorth = player.cash + Math.floor(player.shares * sharePrice) + sum(ownedTile.price) + sum(buildings * houseCost) - totalBankDebt + netP2PBalance`
- **Winner & Tie-Breakers:**
  1. Highest `netWorth`
  2. Highest liquid `cash`
  3. Lowest `totalBankDebt`

---

## 9. Approved Optional UX Enhancements (Strict Scope)

The following quality-of-life features were explicitly approved by the project owner. They are **pure UI/visibility helpers** and must never alter any economic rule or formula above:

1. **Live Net Worth Tracker & Stock Movement Pulse:** Real-time display of each player's calculated `netWorth` alongside the live `sharePrice` and subtle directional movement indicators when inflows/outflows move the market.
2. **Guided "Debt Rescue" Screen:** Unified modal during `DEBT_RESOLUTION` showing the exact Euro shortfall and surfacing all legal rescue actions (sell shares, borrow from Bank, sell buildings/deeds, request P2P loan) in one view.
3. **Turn Activity Feed with Market Impact Tags:** Scrollable play-by-play log of game actions annotated with compact tags whenever an event moves `sharePrice` up or down.

---

## 10. Data File Schemas (`/data`)

All placeholder Euro data lives in `data/` and can be replaced directly with physical board transcriptions without modifying engine code:

- `data/bank.json`: Currency symbol (`€`), starting cash per player, GO salary, Jail fine, bill denominations & counts, finite house/hotel counts, anchor shares (`100`), reserve split ratio (`0.90` / `0.10`), default buyback rate (`0.50`), and loan interest rate (`0.10`).
- `data/board.json`: Ordered array of 40 tiles (`id: 0..39`) with `type` (`go`, `street`, `station`, `utility`, `tax`, `chance`, `community_chest`, `jail`, `free_parking`, `go_to_jail`), names, color groups, prices, rent schedules (`[base, 1h, 2h, 3h, 4h, hotel]`), and `houseCost`.
- `data/cards.json`: `chance` and `communityChest` decks with structured deterministic card effects (`collect`, `pay`, `move_to`, `move_relative`, `nearest_station`, `nearest_utility`, `go_to_jail`, `get_out_of_jail_free`, `repairs`, `pay_each_player`, `collect_from_each_player`).
