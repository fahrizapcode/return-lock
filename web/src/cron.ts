import { useEffect, useState } from 'react';
import { createPublicClient, http } from 'viem';
import { baseSepolia } from 'viem/chains';
import { chain, reactiveAddress } from './config';

// The reactive contract listens to Cron100: it wakes on every Lasna block divisible by 100.
const EVERY = 100;
const SECONDS_PER_BLOCK = 1.08; // measured on Lasna; the countdown is an estimate
const PAYOUT_GRACE = 45; // time for the callback to land on Base after a tick

const lasna = createPublicClient({ transport: http('https://lasna-rpc.rnk.dev/') });

/**
 * Estimated unix time of the cron tick that should settle a rental with this
 * deadline. null while unknown (not enabled, no reactive contract, RPC down).
 */
export function useCronTick(deadline: number | null, now: number): number | null {
  const [head, setHead] = useState<{ block: number; time: number } | null>(null);
  const enabled = deadline !== null && chain.id === baseSepolia.id && !!reactiveAddress;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () =>
      lasna
        .getBlock()
        .then((b) => live && setHead({ block: Number(b.number), time: Number(b.timestamp) }))
        .catch(() => live && setHead(null));
    load();
    const t = setInterval(load, 10_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [enabled]);

  if (!enabled || !head) return null;
  const timeOf = (block: number) => head.time + (block - head.block) * SECONDS_PER_BLOCK;
  const firstAfter = (time: number) => {
    const block = head.block + Math.floor((time - head.time) / SECONDS_PER_BLOCK) + 1;
    return Math.ceil(block / EVERY) * EVERY;
  };
  let tick = firstAfter(deadline!);
  if (timeOf(tick) < now - PAYOUT_GRACE) tick = firstAfter(now);
  return Math.round(timeOf(tick));
}
