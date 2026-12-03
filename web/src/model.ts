import type { Address } from 'viem';
import { duration, eth, firstName, shortAddr, when } from './format';
import { isOpen, Status, type Rental } from './vault';

export type Role = 'owner' | 'renter';

export const DOT: Record<string, string> = {
  Out: '#0A4DFF',
  'Claim open': '#E08A1E',
  Disputed: '#6B63B5',
  Settled: '#B4BCCD',
  Settling: '#0A4DFF',
};

export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function roleOf(r: Rental, me: Address | null): Role | null {
  if (same(r.owner, me)) return 'owner';
  if (same(r.renter, me)) return 'renter';
  return null;
}

export const itemName = (r: Rental) => r.item || `Rental #${r.id}`;
export const renterLabel = (r: Rental) => r.renterName || shortAddr(r.renter);
export const renterFirst = (r: Rental) => firstName(r.renterName, 'The renter');

export function statusLabel(r: Rental, now: number): string {
  if (isOpen(r) && now > r.deadline) return 'Settling';
  switch (r.status) {
    case Status.Active:
      return 'Out';
    case Status.Claimed:
      return 'Claim open';
    case Status.Disputed:
      return 'Disputed';
    default:
      return 'Settled';
  }
}

/** The small grey line under the status in the table. */
export function deadlineLine(r: Rental, role: Role, now: number): string {
  const left = r.deadline - now;
  if (isOpen(r) && left <= 0) return 'Waiting for the next automatic check';
  switch (r.status) {
    case Status.Active:
      if (role === 'renter') return `Return by ${when(r.returnBy)}`;
      return now < r.returnBy ? `Due back ${when(r.returnBy)}` : `Refunds by itself in ${duration(left)}`;
    case Status.Claimed:
      return role === 'owner' ? `${renterFirst(r)} has ${duration(left)} to reply` : `Reply within ${duration(left)}`;
    case Status.Disputed:
      return `Splits in ${duration(left)}`;
    default:
      return outcomeLine(r, role);
  }
}

export function outcomeLine(r: Rental, role: Role | null): string {
  const c = r.events.closed;
  if (!c) return 'Closed';
  if (c.toOwner === 0n) return role === 'owner' ? `${renterFirst(r)} refunded in full` : 'Refunded in full';
  if (c.toRenter === 0n) return `${eth(c.toOwner)} ETH paid to the owner`;
  return `${eth(c.toOwner)} ETH to the owner, ${eth(c.toRenter)} ETH back`;
}

/** What the person should do next, if anything: used for the table button. */
export function primaryAction(r: Rental, role: Role, now: number): string | null {
  if (!isOpen(r) || now > r.deadline) return null;
  if (role === 'owner' && r.status === Status.Active) return 'Confirm return';
  if (role === 'renter' && r.status === Status.Claimed) return 'Respond';
  return null;
}

/** One sentence: what happens if nobody does anything. */
export function silenceLine(r: Rental, role: Role | null): string {
  const renter = renterFirst(r);
  switch (r.status) {
    case Status.Active:
      return role === 'renter'
        ? `If the owner does nothing, you get the full deposit back after ${when(r.deadline)}.`
        : `If you do nothing, ${renter} gets the full deposit back after ${when(r.deadline)}.`;
    case Status.Claimed:
      return role === 'renter'
        ? `If you don’t reply, the ${eth(r.claimAmount)} ETH claim is paid after ${when(r.deadline)}.`
        : `If ${renter} doesn’t reply, your claim is paid after ${when(r.deadline)}.`;
    case Status.Disputed:
      return `Nobody resolves it: the ${eth(r.claimAmount)} ETH claim splits 50/50 after ${when(r.deadline)}.`;
    default:
      return '';
  }
}
