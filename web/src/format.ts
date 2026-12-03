import { formatEther } from 'viem';

/** 0.2 ETH -> "0.20", 0.0015 -> "0.0015", 0.00000012 -> "1.2e-7" */
export function eth(wei: bigint): string {
  const n = Number(formatEther(wei));
  if (n === 0) return '0.00';
  if (n < 0.0001) return n.toPrecision(2);
  const [whole, frac = ''] = n.toFixed(4).split('.');
  return `${whole}.${frac.replace(/0+$/, '').padEnd(2, '0')}`;
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 5)}…${a.slice(-4)}`;
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
export function when(unix: bigint | number): string {
  return dateFmt.format(new Date(Number(unix) * 1000));
}

/** "2d 14h", "3h 12m", "4m 10s" */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

/** "02:41:08", or "2d 14h" when longer than a day */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 86400) return duration(s);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function windowLabel(seconds: number): string {
  if (seconds % 86400 === 0) return seconds === 86400 ? '24 hours' : `${seconds / 86400} days`;
  if (seconds % 3600 === 0) return seconds === 3600 ? '1 hour' : `${seconds / 3600} hours`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

export function firstName(name: string | undefined, fallback: string): string {
  const t = name?.trim();
  return t ? t.split(/\s+/)[0] : fallback;
}
