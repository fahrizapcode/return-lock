import { useCallback, useEffect, useState } from 'react';
import type { Address, Hash } from 'viem';
import { vaultAbi } from './abi';
import { deployBlock, publicClient, vaultAddress } from './config';
import { decodeNote, type Note } from './note';
import snapshotRaw from './snapshot.json?raw';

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

// Public RPCs cap the getLogs block range differently (publicnode allows 50 000,
// sepolia.base.org only 200). Start wide and shrink the chunk whenever a range is
// refused. Rate limits (HTTP 429) are a different error: wait and retry the same range.
const MIN_CHUNK = 100n;
const PARALLEL = 3;
let chunk = 50_000n;

// Scan progress is kept in localStorage, so a later visit only reads new blocks.
const SCAN_KEY = `rl.scan.v1.${vaultAddress?.toLowerCase() ?? 'none'}.${deployBlock}`;
const toJson = (_k: string, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v);
const fromJson = (_k: string, v: unknown) => (typeof v === 'string' && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v);

const eventsById = new Map<bigint, RentalEvents>();
let scannedTo = deployBlock - 1n;
try {
  const saved = JSON.parse(localStorage.getItem(SCAN_KEY) ?? 'null', fromJson) as
    | { scannedTo: bigint; events: [bigint, RentalEvents][] }
    | null;
  if (saved && typeof saved.scannedTo === 'bigint') {
    scannedTo = saved.scannedTo;
    for (const [id, ev] of saved.events) eventsById.set(id, ev);
  }
} catch {
  /* corrupt cache: scan from the deploy block */
}
// Events up to the last build ship with the app (scripts/snapshot.mjs), so a first
// visit does not have to read the whole chain history through a rate-limited RPC.
try {
  const snap = JSON.parse(snapshotRaw, fromJson) as {
    vault: string;
    deployBlock: bigint;
    scannedTo: bigint;
    events: [bigint, RentalEvents][];
  };
  if (snap.vault === vaultAddress?.toLowerCase() && snap.deployBlock === deployBlock && snap.scannedTo > scannedTo) {
    scannedTo = snap.scannedTo;
    for (const [id, ev] of snap.events) eventsById.set(id, { ...eventsById.get(id), ...ev });
  }
} catch {
  /* no usable snapshot: scan from the cache or the deploy block */
}

function saveScan() {
  try {
    localStorage.setItem(SCAN_KEY, JSON.stringify({ scannedTo, events: [...eventsById] }, toJson));
  } catch {
    /* storage full: progress stays in memory */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isRateLimit = (err: unknown) => /429|rate.?limit|too many requests/i.test(String((err as Error)?.message ?? err));

async function fetchLogs(fromBlock: bigint, toBlock: bigint) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await publicClient.getContractEvents({ address: vaultAddress!, abi: vaultAbi, fromBlock, toBlock });
    } catch (err) {
      if (!isRateLimit(err) || attempt >= 5) throw err;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

type Logs = Awaited<ReturnType<typeof fetchLogs>>;
function applyLogs(logs: Logs) {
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
}

async function runScan(): Promise<void> {
  const latest = await publicClient.getBlockNumber({ cacheTime: 0 }); // no cache: a just-mined close must be seen
  while (scannedTo < latest) {
    const ranges: [bigint, bigint][] = [];
    for (let from = scannedTo + 1n; ranges.length < PARALLEL && from <= latest; from += chunk) {
      ranges.push([from, from + chunk - 1n < latest ? from + chunk - 1n : latest]);
    }
    const results = await Promise.allSettled(ranges.map(([f, t]) => fetchLogs(f, t)));
    // Apply results in block order and stop at the first failure.
    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      if (res.status === 'rejected') {
        if (isRateLimit(res.reason) || chunk <= MIN_CHUNK) throw res.reason;
        chunk = chunk / 4n > MIN_CHUNK ? chunk / 4n : MIN_CHUNK;
        break;
      }
      applyLogs(res.value);
      scannedTo = ranges[i][1];
    }
    saveScan();
  }
}

// One scan at a time: polling and page loads share the scan already running.
let scanning: Promise<void> | null = null;
function scanEvents(): Promise<void> {
  if (!vaultAddress) return Promise.resolve();
  scanning ??= runScan().finally(() => {
    scanning = null;
  });
  return scanning;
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
