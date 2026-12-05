# ReturnLock

Rental deposits that settle themselves.

**Demo video (2 min):** https://youtu.be/DekxUKwV1PU

When you lend a camera to a stranger today, you hold their ID card (KTP) or cash, and whoever holds it decides. ReturnLock keeps the deposit in a smart contract instead, and every case has a fixed outcome when the clock runs out. Nobody can hold a deposit hostage by going quiet.

Built for the Reactive Omni Buildathon, track **Set It and Forget It**.

## For judges (60 seconds)

1. **Open the app:** https://returnlock.vercel.app
2. **See a rental that settled itself:** [rental #13](https://returnlock.vercel.app/#/rental/13), the one recorded in the demo video. Nobody clicked anything after the deposit was paid. The deposit was returned through the Callback Proxy **58 seconds after the deadline**.
   - Deposit paid (`openRental`): [`0xc60950ca…2248`](https://sepolia.basescan.org/tx/0xc60950ca19c901b9b3d7643c43d51bb053bb55fa711ba88df0c5d07b919d2248)
   - Automatic payout (`settleDue` from the Callback Proxy): [`0xddd0ac4d…9be7`](https://sepolia.basescan.org/tx/0xddd0ac4dac8c45b461cfb924743f16310e9cfd5005a9ae014b275dc5e5169be7)
   - The Lasna transaction that requested it, triggered by a Cron100 tick: listed under the reactive contract on [Reactscan](https://lasna.reactscan.net/address/0x36cC5b94246744B82EE1F7def42214Ff6e834EB8)
3. **Read the contracts:** both are verified on Sourcify (links under [Contracts](#contracts)). The whole rule lives in [`RentalVault.sol`](src/RentalVault.sol) and [`ReturnLockReactive.sol`](src/ReturnLockReactive.sol).

**Try it yourself (about 5 minutes):**
1. In MetaMask, use **two different accounts** on Base Sepolia: one is the owner, one is the renter. The renter needs a little Base Sepolia ETH from any faucet (0.001 ETH is enough for a deposit plus gas).
2. As the owner, open the app, choose **New rental**, set the return time a few minutes ahead and the window to **1 min (demo)**, then copy the share link.
3. As the renter, open the link and pay the deposit.
4. Do nothing. Once the deadline passes, the rental page shows a countdown to the next automatic check. The deposit comes back on its own, usually within about 2 minutes. A **Settle now** button only appears 5 minutes after the deadline, as a fallback in case the automation is down.

To see the other outcomes, act as the owner before the deadline: **Claim damage** (then stay silent as the renter, and the claim is paid automatically), or claim and then **Dispute** as the renter (nobody resolves it, so the claim is split 50/50 automatically).

## The rule: silence means agreement

| What happens | Outcome |
|---|---|
| Owner confirms the return | Renter refunded in full, immediately |
| Owner stays silent past return date + window | Renter refunded in full, **automatically** |
| Owner claims damage, renter accepts | Owner gets the claim, renter gets the rest |
| Owner claims damage, renter stays silent past the window | Claim paid, **automatically** |
| Renter disputes, nobody resolves it within the window | Claim split 50/50, **automatically** |

If the automation is ever down, anyone can call `settle(id)` once a rental is due and get exactly the same outcome. A deposit can never be stuck.

## Why Reactive Network

A normal contract cannot wake itself up when a deadline passes. Someone has to run a bot that calls it, and that bot can be switched off. In a deposit dispute, the party who benefits from waiting is exactly the party who would switch it off. ReturnLock has no bot.

It needs Reactive for two kinds of reactivity at once:
- **Event-driven:** every deadline is born or moved by an event on Base (`RentalOpened`, `ClaimOpened`, `ClaimDisputed`). The reactive contract learns about it from the event alone, with no indexer or server, and forgets the rental on `RentalClosed`.
- **Time-driven:** a deadline passing is not an event. Nothing happens on chain when a clock runs out. Reactive's Cron gives the contract a heartbeat, so "nobody did anything" can still trigger a payout.

Neither half is enough alone: events without a clock never notice silence, and a clock without events would have to scan the vault on every tick.

```
Base Sepolia                     Reactive Network (Lasna)                  Base Sepolia
RentalVault ── events ──▶  ReturnLockReactive  ── callback ──▶  RentalVault.settleDue()
 RentalOpened                 tracks each deadline                      pays out the deposit
 ClaimOpened                  wakes on every Cron100 tick
 ClaimDisputed                asks for settlement when due
 RentalClosed
```

1. `RentalVault` (Base Sepolia) holds deposits and emits an event whenever a deadline is set or changes.
2. `ReturnLockReactive` (Lasna) subscribes to those events and keeps its own list of open rentals and deadlines. It also subscribes to Reactive's Cron100 event (every 100 Lasna blocks, about 2 minutes). Every tick costs lREACT, so a slower cron keeps the contract funded far longer than Cron10 did.
3. On every Cron tick it checks the list. For each overdue rental it requests a callback to `RentalVault.settleDue(address, id)`.
4. The Callback Proxy calls the vault. The vault checks that the caller is the proxy and that the injected sender is our reactive contract, then applies the rule.

Safety details:
- `settleDue` never reverts when a rental is not due yet, so an early or repeated callback is harmless and pays nothing twice.
- Callback fees are paid only from the vault's **gas reserve** (`balance - totalLocked`). A callback can never spend a renter's deposit.
- A payout to an address that rejects ETH is kept in `owed` and can be withdrawn later; it never blocks the settlement.
- The reactive contract ignores logs from any other contract and never reverts in `react()`.
- After requesting a settlement it waits 120 seconds before asking again for the same rental. If a callback is slow or lost it is retried, and because `settleDue` pays at most once, a retry can never pay twice.
- Only our reactive contract can trigger `settleDue`: the vault checks both the Callback Proxy as the caller and the `rvm` address the proxy injects.
- Fallback: `settle(id)` is public and applies the same rule once a rental is due, so a reactive contract that runs out of lREACT delays a payout but never locks it. A late callback after a manual settle does nothing.

## Contracts

| Contract | Chain | Address |
|---|---|---|
| `RentalVault` | Base Sepolia (84532) | [`0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c`](https://sepolia.basescan.org/address/0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c) |
| `ReturnLockReactive` (Cron100) | Reactive Lasna (5318007) | [`0x36cC5b94246744B82EE1F7def42214Ff6e834EB8`](https://lasna.reactscan.net/address/0x36cC5b94246744B82EE1F7def42214Ff6e834EB8) |

Both contracts are verified on Sourcify (exact match): [vault](https://repo.sourcify.dev/84532/0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c), [reactive contract](https://repo.sourcify.dev/5318007/0x36cC5b94246744B82EE1F7def42214Ff6e834EB8).

## Proof of the full loop (testnet)

Rental #13 (owner stayed silent, deposit returned automatically 58 s after the deadline) is linked under [For judges](#for-judges-60-seconds). Rental #4: the owner claimed damage, the renter stayed silent, and the claim was paid automatically 6 seconds after the deadline.

| Step | Chain | Transaction |
|---|---|---|
| 1. `openRental` | Base Sepolia | [`0x4f574aa9…ebd2`](https://sepolia.basescan.org/tx/0x4f574aa99042369021e585ad3a03333f8144eaad4fad4531f6d8030a6820ebd2) |
| 2. `claimDamage` (starts the response deadline) | Base Sepolia | [`0xb5d476bd…228a`](https://sepolia.basescan.org/tx/0xb5d476bd6857b47aebad87ce5ebe65ab7e71267b2cea465f40441b63d10e228a) |
| 3. `SettlementRequested` on a Cron100 tick | Reactive Lasna | [`0x9b2005b3…a5ea`](https://lasna.reactscan.net/tx/0x9b2005b317e1a1dc0f21c9f3de9e407e3fe1581d9f7a806556e55f546b01a5ea) |
| 4. Callback `settleDue`, emits `RentalClosed` | Base Sepolia | [`0x843be0fe…bbbf`](https://sepolia.basescan.org/tx/0x843be0fe1db293c1ae6f7300f7aaf61b4337d13ea1a278c0f0ee6891b78bbbf6) |

## Run the tests

```bash
forge install foundry-rs/forge-std Reactive-Network/reactive-lib-omni
forge test
```

30 tests, including an end-to-end loop in one EVM: vault event → reactive contract → cron tick → callback → payout.

## Deploy (testnet)

You need Base Sepolia ETH and Lasna lREACT in the same wallet.

```bash
export BASE=https://sepolia.base.org
export LASNA=https://lasna-rpc.rnk.dev/
export PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585   # Callback Proxy on Base Sepolia
export CRON100=0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70   # every 100 blocks, ~2 min

# 1. Vault on Base Sepolia
forge create src/RentalVault.sol:RentalVault --rpc-url $BASE --account testdev --broadcast \
  --constructor-args $PROXY
export VAULT=<Deployed to>

# 2. Gas reserve for callback fees (kept separate from deposits)
cast send $VAULT --value 0.005ether --rpc-url $BASE --account testdev

# 3. Reactive contract on Lasna, funded with lREACT
forge create src/ReturnLockReactive.sol:ReturnLockReactive --rpc-url $LASNA --account testdev --broadcast \
  --value 2ether --constructor-args 84532 $VAULT $CRON100
export REACTIVE=<Deployed to>

# 4. Tell the vault which reactive contract may settle
cast send $VAULT "setReactive(address)" $REACTIVE --rpc-url $BASE --account testdev
```

## Web app

`web/` is a Vite + React + viem app: landing page, dashboard (lending / renting, claims, history), new rental with a share link and QR code, the renter's pay-deposit page, and the rental detail page with every action (confirm return, claim, accept, dispute, withdraw).

The contract does not store item names or claim reasons. The app appends them to the end of the transaction calldata (`"RL1"` + JSON). Solidity ignores trailing bytes, and the app reads them back from the transaction, so both sides see the item name without any server.

```bash
cd web
npm install
cp .env.example .env.local   # set VITE_VAULT_ADDRESS, VITE_REACTIVE_ADDRESS, VITE_DEPLOY_BLOCK
npm run dev
npm run build                # static site in web/dist (GitHub Pages / Vercel)
```

After changing the contract, run `forge build` then `npm run abi` in `web/` to refresh `src/abi.ts`.

Local testing without MetaMask: run `anvil`, deploy the vault to it, and set `VITE_CHAIN=anvil` plus `VITE_DEV_KEYS` (anvil's test keys) in `web/.env.local`. The app then shows a test-account picker instead of a wallet button.

## Demo the full loop

```bash
# Renter opens a rental: return in 60 s, 60 s response window
RETURN_BY=$(( $(date +%s) + 60 ))
cast send $VAULT "openRental(address,uint64,uint64)" <OWNER_ADDRESS> $RETURN_BY 60 \
  --value 0.001ether --rpc-url $BASE --account renter

# Owner does nothing. After about 2 minutes plus a Cron100 tick (up to ~2 more minutes):
cast call $VAULT "rentals(uint256)" 1 --rpc-url $BASE     # status 4 = Closed
```

Where to look afterwards:
1. `openRental` transaction on Base Sepolia (origin event)
2. The reactive transaction on Lasna (`SettlementRequested`): see the reactive contract on https://lasna.reactscan.net/
3. The callback transaction on Base Sepolia calling `settleDue`, with the `RentalClosed` event

## Limits and roadmap

What it does not do yet, honestly:
- **No arbiter.** An unresolved dispute is split in half. That is fair enough to stop either side from stalling, but it is not justice. Next: an optional arbiter chosen when the rental opens (a rental shop association, for example) who can decide a dispute before the split happens.
- **No late fee.** If the renter returns the item late, the owner has to use a damage claim to charge for it. Next: a per-day late fee written into the rental, and a "not returned" claim that pays the owner the full deposit if the renter stays silent.
- **An owner who forgets to act refunds the renter.** This is by design (silence means agreement), but the app should remind owners before the deadline. Next: notifications.
- **The cron runs even with no open rentals**, which costs lREACT around the clock (about 0.4 lREACT per hour on Cron100). Next: subscribe to the cron only while at least one rental is open, and unsubscribe when the last one closes.
- **Clock differences.** Deadlines are compared using Reactive Network's clock; the vault re-checks with Base's clock, so a slightly early callback simply does nothing and is retried after 2 minutes.
- **Testnet only.** Amounts are in ETH. A real product for Indonesian rental shops would put a licensed payment partner (QRIS) in front, so renters pay in rupiah and never see a wallet.
