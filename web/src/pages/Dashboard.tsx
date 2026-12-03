import { useEffect, useMemo, useState } from 'react';
import { AccountBox, NeedWallet, SetupNotice, TxLink } from '../components';
import { reactscanUrl, txUrl, vaultAddress } from '../config';
import { clock, eth, shortAddr } from '../format';
import {
  deadlineLine,
  itemName,
  outcomeLine,
  primaryAction,
  renterFirst,
  renterLabel,
  same,
  silenceLine,
  statusLabel,
  type Role,
} from '../model';
import { closedAutomatically, isOpen, loadRentals, Status, useNow, usePolling, type Rental } from '../vault';
import { useWallet } from '../wallet';
import { DashboardView, type RowVM, type View } from './DashboardView';

const ROLE_KEY = 'rl.role';

export function Dashboard({ view }: { view: View }) {
  const { account } = useWallet();
  const now = useNow();
  const [role, setRole] = useState<Role>(() => (localStorage.getItem(ROLE_KEY) as Role) || 'owner');
  const pickRole = (r: Role) => {
    localStorage.setItem(ROLE_KEY, r);
    setRole(r);
  };
  const { data: all, error } = usePolling(loadRentals, [view, account]);

  const mine = useMemo(
    () => (all ?? []).filter((r) => (role === 'owner' ? same(r.owner, account) : same(r.renter, account))),
    [all, role, account],
  );
  const claimsCount = (all ?? []).filter(
    (r) => (same(r.owner, account) || same(r.renter, account)) && (r.status === Status.Claimed || r.status === Status.Disputed),
  ).length;

  const shown = mine.filter((r) =>
    view === 'history' ? r.status === Status.Closed : view === 'claims' ? r.status === Status.Claimed || r.status === Status.Disputed : isOpen(r),
  );

  const open = mine.filter(isOpen);
  const held = open.reduce((s, r) => s + r.deposit, 0n);
  const next = open.filter((r) => r.deadline > now).sort((a, b) => a.deadline - b.deadline)[0];

  const rows: RowVM[] = shown.map((r) => {
    const action = primaryAction(r, role, now);
    return {
      id: r.id.toString(),
      item: itemName(r),
      party: role === 'owner' ? renterLabel(r) : shortAddr(r.owner),
      deposit: eth(r.deposit),
      status: statusLabel(r, now),
      deadline: deadlineLine(r, role, now),
      action: action ?? 'View',
      primary: !!action,
      to: `/rental/${r.id}`,
    };
  });

  const emptyText =
    view === 'history'
      ? 'No finished rentals yet.'
      : view === 'claims'
        ? 'No open claims.'
        : role === 'owner'
          ? 'Nothing lent out right now. Create a rental and send the link to your renter.'
          : 'You are not renting anything right now. Open a link from an owner to pay a deposit.';

  let body = null;
  if (!vaultAddress) body = <SetupNotice />;
  else if (!account) body = <NeedWallet />;
  else if (error && !all) body = <div className="error">Could not load rentals: {error}</div>;
  else if (!all) body = <div className="empty">Loading rentals…</div>;

  return (
    <DashboardView
      view={view}
      role={role}
      onRole={pickRole}
      rows={rows}
      claimsCount={claimsCount}
      heldLabel={role === 'owner' ? `Held for ${open.length} open rental${open.length === 1 ? '' : 's'}` : `Your deposits in ${open.length} open rental${open.length === 1 ? '' : 's'}`}
      held={eth(held)}
      countdown={next ? clock(next.deadline - now) : '--:--:--'}
      nextLine={next ? `${itemName(next)}. ${silenceLine(next, role)}` : 'Nothing is waiting on a deadline.'}
      account={<AccountBox />}
      body={body}
      empty={
        <div className="empty">
          <span>{emptyText}</span>
          {role === 'owner' && view === 'rentals' && (
            <a className="btn btn-primary" href="#/new">
              New rental
            </a>
          )}
        </div>
      }
      footer={all && account ? <LastAuto rentals={all} /> : null}
    />
  );
}

/** "Last automatic settlement": the newest rental closed through the Reactive callback. */
function LastAuto({ rentals }: { rentals: Rental[] }) {
  const [hit, setHit] = useState<Rental | null>(null);
  const closed = rentals
    .filter((r) => r.events.closed)
    .sort((a, b) => Number(b.events.closed!.block - a.events.closed!.block))
    .slice(0, 5);
  const key = closed.map((r) => r.id).join(',');

  useEffect(() => {
    let live = true;
    (async () => {
      for (const r of closed) {
        if (await closedAutomatically(r)) {
          if (live) setHit(r);
          return;
        }
      }
    })().catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!hit) return null;
  return (
    <section className="foot-note">
      <span>
        Last automatic settlement: <b>{itemName(hit)}</b>, {outcomeLine(hit, null).replace('Refunded in full', `${eth(hit.deposit)} ETH back to ${renterFirst(hit)}`)}
      </span>
      <span className="links">
        <TxLink url={hit.events.opened ? txUrl(hit.events.opened.tx) : null}>Base event</TxLink>
        <TxLink url={reactscanUrl}>Reactive contract</TxLink>
        <TxLink url={txUrl(hit.events.closed!.tx)}>Callback</TxLink>
      </span>
    </section>
  );
}
