import { useEffect, useState } from 'react';
import { parseEther } from 'viem';
import { AccountBox, MobileNav, SetupNotice, StatusText, TxLink } from '../components';
import { reactscanUrl, txUrl } from '../config';
import { clock, eth, shortAddr, when, windowLabel } from '../format';
import { itemName, outcomeLine, renterFirst, renterLabel, roleOf, silenceLine, statusLabel, type Role } from '../model';
import { encodeNote } from '../note';
import { href } from '../router';
import { useCronTick } from '../cron';
import { blockTime, closedAutomatically, isOpen, loadOwed, loadRental, Status, useNow, usePolling, type Rental } from '../vault';
import { errorText, sendVault, useWallet } from '../wallet';

export function Detail({ id }: { id: bigint }) {
  const wallet = useWallet();
  const now = useNow();
  const { data: rental, error, refresh } = usePolling(() => loadRental(id), [id]);
  const { data: owed, refresh: refreshOwed } = usePolling(
    () => (wallet.account ? loadOwed(wallet.account) : Promise.resolve(0n)),
    [wallet.account],
  );

  const overdue = !!rental && isOpen(rental) && now > rental.deadline;
  const tick = useCronTick(overdue ? rental.deadline : null, now);

  if (rental === undefined || rental === null) {
    return (
      <div className="page with-nav">
        <div className="page-inner">
          <Head />
          <SetupNotice />
          {error ? (
            <div className="error">Could not load this rental: {error}</div>
          ) : rental === null ? (
            <div className="empty">Rental #{id.toString()} does not exist.</div>
          ) : (
            <div className="empty">Loading…</div>
          )}
        </div>
        <MobileNav />
      </div>
    );
  }

  const r = rental;
  const role = roleOf(r, wallet.account);
  const label = statusLabel(r, now);
  const open = isOpen(r);
  const left = r.deadline - now;
  const after = () => {
    refresh();
    refreshOwed();
  };

  return (
    <div className="page with-nav">
      <div className="page-inner">
        <header className="page-head">
          <Head />
          <div className="title-row">
            <h1>{itemName(r)}</h1>
            <span className="num">#{r.id.toString()}</span>
            <StatusText label={label}>{headline(r, role, label)}</StatusText>
          </div>
        </header>

        <section className="figures">
          <div className="figure">
            <span>{open ? 'Deposit locked' : 'Deposit'}</span>
            <span className="figure-value num">
              {eth(r.deposit)}
              <small> ETH</small>
            </span>
          </div>
          {open && (
            <div className="figure">
              <span>{overdue && tick ? 'Next automatic check in' : role === 'renter' && r.status === Status.Claimed ? 'Reply within' : 'Settles by itself in'}</span>
              <span className="figure-value blue num">{left > 0 ? clock(left) : tick && tick > now ? `≈ ${clock(tick - now)}` : 'Now'}</span>
            </div>
          )}
          <p>{open ? (left > 0 ? silenceLine(r, role) : 'The deadline has passed. The next automatic check settles it, usually within a few minutes.') : outcomeLine(r, role)}</p>
        </section>

        <div className="split">
          <div className="split-main">
            <dl className="facts">
              <div>
                <dt>Renter</dt>
                <dd>{renterLabel(r)}</dd>
                <dd className="sub num">{shortAddr(r.renter)}</dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd className="num">{shortAddr(r.owner)}</dd>
              </div>
              <div>
                <dt>Return by</dt>
                <dd className="num">{when(r.returnBy)}</dd>
              </div>
              <div>
                <dt>Response window</dt>
                <dd>{windowLabel(r.window)}</dd>
              </div>
            </dl>

            <Timeline r={r} now={now} />

            <section className="foot-note">
              <span>On-chain record</span>
              <span className="links">
                <TxLink url={r.events.opened ? txUrl(r.events.opened.tx) : null}>Deposit locked (Base)</TxLink>
                {r.events.claimed && <TxLink url={txUrl(r.events.claimed.tx)}>Claim (Base)</TxLink>}
                {r.events.disputed && <TxLink url={txUrl(r.events.disputed.tx)}>Dispute (Base)</TxLink>}
                <TxLink url={reactscanUrl}>{reactscanUrl ? 'Reactive contract (Lasna)' : 'Reactive check pending'}</TxLink>
                <TxLink url={r.events.closed ? txUrl(r.events.closed.tx) : null}>{r.events.closed ? 'Payout (Base)' : 'Payout pending'}</TxLink>
              </span>
            </section>
          </div>

          <aside className="panel">
            <h2>{role ? 'Your action' : 'Details'}</h2>
            <ActionPanel r={r} role={role} now={now} onDone={after} />
            {!!owed && owed > 0n && <Withdraw amount={owed} onDone={after} />}
          </aside>
        </div>
      </div>
      <MobileNav />
    </div>
  );
}

function Head() {
  return (
    <div className="top-bar">
      <a className="back" href={href('/app')}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Rentals
      </a>
      <AccountBox />
    </div>
  );
}

function headline(r: Rental, role: Role | null, label: string): string {
  if (label === 'Settling') return 'Settling';
  switch (r.status) {
    case Status.Active:
      return role === 'renter' ? 'With you' : `Out with ${renterFirst(r)}`;
    case Status.Claimed:
      return role === 'renter' ? 'Damage claim from the owner' : 'Claim open';
    case Status.Disputed:
      return 'Disputed';
    default:
      return 'Settled';
  }
}

// ------------------------------------------------------------------ timeline

type Step = { when: string; title: string; body: string; done?: boolean; now?: boolean };

function Timeline({ r, now }: { r: Rental; now: number }) {
  const [times, setTimes] = useState<Record<string, number>>({});
  const [auto, setAuto] = useState(false);
  const ev = r.events;
  const key = [ev.opened?.block, ev.claimed?.block, ev.disputed?.block, ev.closed?.block].join(',');

  useEffect(() => {
    let live = true;
    (async () => {
      const t: Record<string, number> = {};
      for (const k of ['opened', 'claimed', 'disputed', 'closed'] as const) {
        const e = ev[k];
        if (e) t[k] = await blockTime(e.block);
      }
      const a = await closedAutomatically(r);
      if (live) {
        setTimes(t);
        setAuto(a);
      }
    })().catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const at = (k: string) => (times[k] ? when(times[k]) : '…');
  const renter = renterFirst(r);
  const steps: Step[] = [{ when: at('opened'), title: 'Deposit locked', body: `${renter} sent ${eth(r.deposit)} ETH to the vault.`, done: true }];
  if (ev.claimed) steps.push({ when: at('claimed'), title: 'Damage claimed', body: `The owner claimed ${eth(r.claimAmount)} ETH${r.reason ? `: “${r.reason}”` : '.'}`, done: true });
  if (ev.disputed) steps.push({ when: at('disputed'), title: 'Claim disputed', body: `${renter} disputed the claim.`, done: true });

  if (r.status === Status.Closed) {
    steps.push({
      when: at('closed'),
      title: auto ? 'Settled by itself' : 'Settled',
      body: `${outcomeLine(r, null)}.${auto ? ' Triggered by the Reactive contract, no one had to act.' : ''}`,
      done: true,
    });
  } else {
    steps.push({ when: 'Now', title: nowTitle(r), body: nowBody(r, now), now: true });
    if (r.status === Status.Active) {
      if (now < r.returnBy) steps.push({ when: when(r.returnBy), title: 'Return due', body: `Confirm the return or report damage within ${windowLabel(r.window)}.` });
      steps.push({ when: when(r.deadline), title: 'Settles by itself', body: `If nobody acts, ${renter} is refunded in full.` });
    } else if (r.status === Status.Claimed) {
      steps.push({ when: when(r.deadline), title: 'Claim settles by itself', body: `If ${renter} doesn’t reply, the claim is paid.` });
    } else if (r.status === Status.Disputed) {
      steps.push({ when: when(r.deadline), title: 'Splits by itself', body: `Nobody resolves it: ${eth(r.claimAmount / 2n)} ETH to each side of the claim.` });
    }
  }

  return (
    <section>
      <h2 className="sub">Timeline</h2>
      <ol className="timeline">
        {steps.map((s, i) => (
          <li key={i}>
            <span className={`t-when num${s.now ? ' now' : ''}`}>{s.when}</span>
            <span className="t-body">
              <span className={`t-title${s.done || s.now ? ' on' : ''}`}>{s.title}</span>
              <span className="t-text">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function nowTitle(r: Rental): string {
  if (r.status === Status.Claimed) return 'Waiting for the renter';
  if (r.status === Status.Disputed) return 'Dispute open';
  return 'Rental in progress';
}
function nowBody(r: Rental, now: number): string {
  if (now > r.deadline) return 'Deadline passed. Waiting for the next automatic check.';
  if (r.status === Status.Claimed) return `${renterFirst(r)} can accept or dispute.`;
  if (r.status === Status.Disputed) return 'Waiting for the deadline.';
  return now < r.returnBy ? 'Nothing to do yet.' : 'The return date has passed. The owner can confirm or claim.';
}

// ------------------------------------------------------------------ actions

function useSend(onDone: () => void) {
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, f: () => ReturnType<typeof sendVault>) => {
    setError(null);
    setBusy(key);
    try {
      await f();
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return { wallet, busy, error, run };
}

/** Seconds past the deadline before "Settle now" appears. */
const FALLBACK_AFTER = 300;

function ActionPanel({ r, role, now, onDone }: { r: Rental; role: Role | null; now: number; onDone: () => void }) {
  const { wallet, busy, error, run } = useSend(onDone);
  const [mode, setMode] = useState<'return' | 'claim'>('return');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const renter = renterFirst(r);
  const late = now > r.deadline;

  if (!wallet.account) {
    return (
      <>
        <p>Connect the owner’s or renter’s wallet to act on this rental.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={wallet.connect} disabled={wallet.connecting}>
          Connect wallet
        </button>
      </>
    );
  }
  if (!role) return <p>You are viewing this rental. Only the owner and the renter can act on it.</p>;

  if (r.status === Status.Closed) return <p>{outcomeLine(r, role)}. Nothing left to do.</p>;
  const errorBox = error && <p className="error">{error}</p>;

  if (late) {
    // The manual fallback only shows once the cron has clearly missed, so nobody races the automation.
    const fallback = now > r.deadline + FALLBACK_AFTER;
    return (
      <>
        <p>The deadline has passed, so the rental settles by itself on the next automatic check. No action needed.</p>
        {fallback && (
          <>
            <p className="hint">Not settled yet? Anyone can apply the same rule now. The outcome is identical.</p>
            {errorBox}
            <button type="button" className="btn btn-outline btn-block" disabled={!!busy} onClick={() => run('settle', () => sendVault(wallet, { fn: 'settle', args: [r.id] }))}>
              {busy === 'settle' ? 'Confirm in your wallet…' : 'Settle now'}
            </button>
          </>
        )}
      </>
    );
  }

  if (role === 'owner' && r.status === Status.Active) {
    let claimWei: bigint | null = null;
    try {
      claimWei = amount.trim() ? parseEther(amount.trim()) : null;
    } catch {
      claimWei = null;
    }
    const claimOk = claimWei !== null && claimWei > 0n && claimWei <= r.deposit;
    return (
      <>
        <div className="seg seg-fill" role="group" aria-label="Choose action">
          <button type="button" aria-pressed={mode === 'return'} onClick={() => setMode('return')}>
            Item returned
          </button>
          <button type="button" aria-pressed={mode === 'claim'} onClick={() => setMode('claim')}>
            Report damage
          </button>
        </div>
        {mode === 'return' ? (
          <>
            <p>
              The item is back and fine. {renter} gets <b className="num">{eth(r.deposit)} ETH</b> right away.
            </p>
            {errorBox}
            <button type="button" className="btn btn-primary btn-block" disabled={!!busy} onClick={() => run('return', () => sendVault(wallet, { fn: 'markReturned', args: [r.id] }))}>
              {busy === 'return' ? 'Confirm in your wallet…' : 'Confirm return'}
            </button>
          </>
        ) : (
          <>
            <label className="field">
              Amount
              <span className="input-wrap" style={{ background: '#fff' }}>
                <input className="num" type="text" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.'))} />
                <span>of {eth(r.deposit)} ETH</span>
              </span>
            </label>
            <label className="field">
              What happened
              <textarea className="textarea" rows={3} maxLength={140} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Scratch on the lens hood" />
            </label>
            <p className="hint">
              {renter} has {windowLabel(r.window)} to accept or dispute. Silence pays the claim. An unresolved dispute splits it in half.
            </p>
            {errorBox}
            <button
              type="button"
              className="btn btn-dark btn-block"
              disabled={!!busy || !claimOk}
              onClick={() => run('claim', () => sendVault(wallet, { fn: 'claimDamage', args: [r.id, claimWei!] }, encodeNote({ r: reason })))}
            >
              {busy === 'claim' ? 'Confirm in your wallet…' : 'Submit claim'}
            </button>
          </>
        )}
      </>
    );
  }

  if (role === 'renter' && r.status === Status.Claimed) {
    return (
      <>
        {r.reason && <p className="quote">“{r.reason}”</p>}
        <dl className="terms plain">
          <div>
            <dt>Your deposit</dt>
            <dd className="num">{eth(r.deposit)} ETH</dd>
          </div>
          <div>
            <dt>Claimed</dt>
            <dd className="num">{eth(r.claimAmount)} ETH</dd>
          </div>
          <div className="total">
            <dt>You get back</dt>
            <dd className="num">{eth(r.deposit - r.claimAmount)} ETH</dd>
          </div>
        </dl>
        {errorBox}
        <button type="button" className="btn btn-primary btn-block" style={{ height: 50, fontSize: 15 }} disabled={!!busy} onClick={() => run('accept', () => sendVault(wallet, { fn: 'acceptClaim', args: [r.id] }))}>
          {busy === 'accept' ? 'Confirm in your wallet…' : 'Accept claim'}
        </button>
        <button type="button" className="btn btn-outline btn-block" style={{ height: 50, fontSize: 15 }} disabled={!!busy} onClick={() => run('dispute', () => sendVault(wallet, { fn: 'disputeClaim', args: [r.id] }))}>
          {busy === 'dispute' ? 'Confirm in your wallet…' : 'Dispute'}
        </button>
        <p className="hint" style={{ textAlign: 'center', fontSize: 12 }}>
          A dispute nobody resolves splits the {eth(r.claimAmount)} ETH in half.
        </p>
      </>
    );
  }

  if (r.status === Status.Active) return <p>Waiting for the owner to confirm the return. {silenceLine(r, role)}</p>;
  if (r.status === Status.Claimed) return <p>Waiting for {renter} to accept or dispute your {eth(r.claimAmount)} ETH claim. {silenceLine(r, role)}</p>;
  return <p>{silenceLine(r, role)}</p>;
}

function Withdraw({ amount, onDone }: { amount: bigint; onDone: () => void }) {
  const { wallet, busy, error, run } = useSend(onDone);
  return (
    <>
      <p>
        A payout to your address could not be delivered directly. <b className="num">{eth(amount)} ETH</b> is waiting for you.
      </p>
      {error && <p className="error">{error}</p>}
      <button type="button" className="btn btn-dark btn-block" disabled={!!busy} onClick={() => run('w', () => sendVault(wallet, { fn: 'withdraw', args: [] }))}>
        {busy ? 'Confirm in your wallet…' : 'Withdraw'}
      </button>
    </>
  );
}
