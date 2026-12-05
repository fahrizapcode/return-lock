import { useCallback, useEffect, useState } from 'react';
import type { Address, Hash } from 'viem';
import { vaultAbi } from './abi';
import { deployBlock, publicClient, vaultAddress } from './config';
import { decodeNote, type Note } from './note';

export enum Status {
  None = 0,
  Active = 1,
  Claimed = 2,
  Disputed = 3,
  Closed = 4,
}

export type Rental = {
  id: bigint;
  renter: Address;
  owner: Address;
  deposit: bigint;
  claimAmount: bigint;
  returnBy: number;
  window: number;
  /** current deadline: end of the owner window, the reply window or the dispute window */
  deadline: number;
  status: Status;
  /** from openRental calldata */
  item?: string;
  renterName?: string;
  /** from claimDamage calldata */
  reason?: string;
  events: RentalEvents;
};

export type EventRef = { tx: Hash; block: bigint };
export type RentalEvents = {
  opened?: EventRef;
  claimed?: EventRef;
  disputed?: EventRef;
  closed?: EventRef & { toOwner: bigint; toRenter: bigint };
};

export const isOpen = (r: Rental) =>
  r.status === Status.Active || r.status === Status.Claimed || r.status === Status.Disputed;

// ------------------------------------------------------------------ event log

// Public RPCs cap the getLogs block range differently (sepolia.base.org allows
// only 200). Start wide and shrink the chunk whenever a request is refused.
const MIN_CHUNK = 100n;
let chunk = 9_000n;
const eventsById = new Map<bigint, RentalEvents>();
let scannedTo = deployBlock - 1n;

async function scanEvents(): Promise<void> {
  if (!vaultAddress) return;
  const latest = await publicClient.getBlockNumber({ cacheTime: 0 }); // no cache: a just-mined close must be seen
  while (scannedTo < latest) {
    const from = scannedTo + 1n;
    const to = from + chunk - 1n < latest ? from + chunk - 1n : latest;
    let logs;
    try {
      logs = await publicClient.getContractEvents({ address: vaultAddress, abi: vaultAbi, fromBlock: from, toBlock: to });
    } catch (err) {
      if (chunk <= MIN_CHUNK) throw err;
      chunk = chunk / 4n > MIN_CHUNK ? chunk / 4n : MIN_CHUNK;
      continue;
    }
    for (const log of logs) {
      const args = log.args as { id?: bigint; toOwner?: bigint; toRenter?: bigint };
      if (args.id === undefined || !log.transactionHash) continue;
      const ev = eventsById.get(args.id) ?? {};
      const ref = { tx: log.transactionHash, block: log.blockNumber };
      if (log.eventName === 'RentalOpened') ev.opened = ref;
      else if (log.eventName === 'ClaimOpened') ev.claimed = ref;
      else if (log.eventName === 'ClaimDisputed') ev.disputed = ref;
      else if (log.eventName === 'RentalClosed') ev.closed = { ...ref, toOwner: args.toOwner ?? 0n, toRenter: args.toRenter ?? 0n };
      eventsById.set(args.id, ev);
    }
    scannedTo = to;
  }
}

// ------------------------------------------------------- transaction lookups

type TxInfo = { input: `0x${string}`; to: Address | null; from: Address };
const TX_CACHE_KEY = 'rl.tx.v1';
const txCache: Record<string, TxInfo> = (() => {
  try {
    return JSON.parse(localStorage.getItem(TX_CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
})();

export async function txInfo(hash: Hash): Promise<TxInfo> {
  const hit = txCache[hash];
  if (hit) return hit;
  const tx = await publicClient.getTransaction({ hash });
  const info: TxInfo = { input: tx.input, to: tx.to ?? null, from: tx.from };
  txCache[hash] = info;
  try {
    localStorage.setItem(TX_CACHE_KEY, JSON.stringify(txCache));
  } catch {
    /* storage full: cache stays in memory */
  }
  return info;
}

/** A RentalClosed that did not come from a direct vault call came through the Callback Proxy. */
export async function closedAutomatically(r: Rental): Promise<boolean> {
  if (!r.events.closed || !vaultAddress) return false;
  const t = await txInfo(r.events.closed.tx);
  return t.to?.toLowerCase() !== vaultAddress.toLowerCase();
}

const blockTimes = new Map<bigint, number>();
export async function blockTime(block: bigint): Promise<number> {
  const hit = blockTimes.get(block);
  if (hit) return hit;
  const b = await publicClient.getBlock({ blockNumber: block });
  blockTimes.set(block, Number(b.timestamp));
  return Number(b.timestamp);
}

// ---------------------------------------------------------------- rentals

async function readRental(id: bigint): Promise<Rental> {
  const [renter, owner, deposit, claimAmount, returnBy, window, deadline, status] = await publicClient.readContract({
    address: vaultAddress!,
    abi: vaultAbi,
    functionName: 'rentals',
    args: [id],
  });
  const events = eventsById.get(id) ?? {};
  let note: Note = {};
  let reason: string | undefined;
  if (events.opened) note = decodeNote((await txInfo(events.opened.tx)).input, 3);
  if (events.claimed) reason = decodeNote((await txInfo(events.claimed.tx)).input, 2).r;
  return {
    id,
    renter,
    owner,
    deposit,
    claimAmount,
    returnBy: Number(returnBy),
    window: Number(window),
    deadline: Number(deadline),
    status: status as Status,
    item: note.i,
    renterName: note.n,
    reason,
    events,
  };
}

export async function loadRentals(): Promise<Rental[]> {
  if (!vaultAddress) return [];
  await scanEvents();
  const count = await publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'rentalCount' });
  const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
  const rentals = await Promise.all(ids.map(readRental));
  return rentals.reverse(); // newest first
}

export async function loadRental(id: bigint): Promise<Rental | null> {
  if (!vaultAddress) return null;
  await scanEvents();
  const r = await readRental(id);
  return r.status === Status.None ? null : r;
}

export async function loadOwed(who: Address): Promise<bigint> {
  if (!vaultAddress) return 0n;
  return publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'owed', args: [who] });
}

// ------------------------------------------------------------------ hooks

/** Loads data, refreshes every 15 s and whenever `refresh()` is called. */
export function usePolling<T>(load: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: string | null; refresh: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    load()
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message.split('\n')[0] : String(e)));
    const t = setTimeout(refresh, 15_000);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { data, error, refresh };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
