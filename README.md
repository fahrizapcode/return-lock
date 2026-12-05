# ReturnLock

Rental deposits that settle themselves.

**Demo video (2 min):** https://youtu.be/DekxUKwV1PU

When you lend a camera to a stranger today, you hold their ID card (KTP) or cash, and whoever holds it decides. ReturnLock keeps the deposit in a smart contract instead, and every case has a fixed outcome when the clock runs out. Nobody can hold a deposit hostage by going quiet.

Built for the Reactive Omni Buildathon, track **Set It and Forget It**.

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

A normal contract cannot wake itself up when a deadline passes. Someone has to run a bot that calls it, and that bot can be switched off. ReturnLock has no bot:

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
- Fallback: `settle(id)` is public and applies the same rule once a rental is due, so a reactive contract that runs out of lREACT delays a payout but never locks it. A late callback after a manual settle does nothing.

## Contracts

| Contract | Chain | Address |
|---|---|---|
| `RentalVault` | Base Sepolia (84532) | [`0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c`](https://sepolia.basescan.org/address/0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c) |
| `ReturnLockReactive` (Cron100) | Reactive Lasna (5318007) | [`0x36cC5b94246744B82EE1F7def42214Ff6e834EB8`](https://lasna.reactscan.net/address/0x36cC5b94246744B82EE1F7def42214Ff6e834EB8) |

Both contracts are verified on Sourcify (exact match): [vault](https://repo.sourcify.dev/84532/0x1f510100DeD9F28B9F2c4D2ba408B56d4aAd995c), [reactive contract](https://repo.sourcify.dev/5318007/0x36cC5b94246744B82EE1F7def42214Ff6e834EB8).

## Proof of the full loop (testnet)

Rental #4: the owner claimed damage, the renter stayed silent, and the claim was paid automatically 6 seconds after the deadline.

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

Proof to collect for the submission:
1. `openRental` transaction on Base Sepolia (origin event)
2. The reactive transaction on Lasna (`SettlementRequested`) — see https://lasna.reactscan.net/
3. The callback transaction on Base Sepolia calling `settleDue`, with the `RentalClosed` event

## Limits

- No arbiter: an unresolved dispute is split in half. A real product would add a trusted resolver.
- Deadlines are compared using Reactive Network's clock; the vault re-checks with Base's clock, so a slightly early callback simply does nothing and is retried after 2 minutes.
- Testnet only. Amounts are in ETH; a real product for Indonesian rental shops would need a licensed payment partner (QRIS) in front.
