import { useState } from 'react';
import { isAddress, type Address } from 'viem';
import { AccountBox, Brand, SetupNotice } from '../components';
import { addressUrl, chain } from '../config';
import { duration, eth, firstName, shortAddr, when, windowLabel } from '../format';
import { same } from '../model';
import { encodeNote } from '../note';
import { go } from '../router';
import { useNow } from '../vault';
import { errorText, sendVault, useWallet } from '../wallet';

type Terms = { owner: Address; deposit: bigint; returnBy: number; window: number; item: string; renter: string };

function parse(q: URLSearchParams): Terms | null {
  const owner = q.get('o') ?? '';
  try {
    const deposit = BigInt(q.get('d') ?? '0');
    const returnBy = Number(q.get('r'));
    const window = Number(q.get('w'));
    if (!isAddress(owner) || deposit <= 0n || !Number.isInteger(returnBy) || !Number.isInteger(window) || window < 60) return null;
    return { owner, deposit, returnBy, window, item: (q.get('i') ?? '').slice(0, 140), renter: (q.get('n') ?? '').slice(0, 140) };
  } catch {
    return null;
  }
}

export function Pay({ query }: { query: URLSearchParams }) {
  const t = parse(query);
  const wallet = useWallet();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!t) {
    return (
      <div className="page">
        <div className="page-inner">
          <Brand />
          <div className="error">This rental link is incomplete. Ask the owner to send it again.</div>
        </div>
      </div>
    );
  }

  const expired = t.returnBy <= now + 30;
  const isOwner = same(wallet.account, t.owner);
  const item = t.item || 'Rental';

  const pay = async () => {
    setError(null);
    setBusy(true);
    try {
      const { openedId } = await sendVault(
        wallet,
        { fn: 'openRental', args: [t.owner, BigInt(t.returnBy), BigInt(t.window)], value: t.deposit },
        encodeNote({ i: t.item, n: t.renter }),
      );
      go(openedId ? `/rental/${openedId}` : '/app');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-inner">
        <header className="page-head">
          <div className="top-bar">
            <Brand />
            <AccountBox />
          </div>
        </header>
        <SetupNotice />

        <div className="page-head">
          <div className="title-row">
            <h1>{item}</h1>
          </div>
          <p>
            Deposit request {t.renter ? `for ${t.renter} ` : ''}from{' '}
            {addressUrl(t.owner) ? (
              <a href={addressUrl(t.owner)!} target="_blank" rel="noreferrer" className="num">
                {shortAddr(t.owner)}
              </a>
            ) : (
              <span className="num">{shortAddr(t.owner)}</span>
            )}
          </p>
        </div>

        <section className="figures">
          <div className="figure">
            <span>Deposit to lock</span>
            <span className="figure-value num">
              {eth(t.deposit)}
              <small> ETH</small>
            </span>
          </div>
          <div className="figure">
            <span>Return by</span>
            <span className="figure-value blue num" style={{ fontSize: 40 }}>
              {when(t.returnBy)}
            </span>
          </div>
          <p>{expired ? 'This link has expired.' : `${duration(t.returnBy - now)} from now.`}</p>
        </section>

        <div className="split">
          <div className="split-main">
            <section>
              <h2 className="sub">What happens to your deposit</h2>
              <dl className="terms">
                <div>
                  <dt>The owner confirms the return</dt>
                  <dd>You get {eth(t.deposit)} ETH back right away</dd>
                </div>
                <div>
                  <dt>The owner stays silent until {when(t.returnBy + t.window)}</dt>
                  <dd>You get {eth(t.deposit)} ETH back automatically</dd>
                </div>
                <div>
                  <dt>The owner reports damage</dt>
                  <dd>You have {windowLabel(t.window)} to accept or dispute</dd>
                </div>
                <div>
                  <dt>A dispute nobody resolves</dt>
                  <dd>The claim is split 50/50</dd>
                </div>
              </dl>
            </section>
          </div>

          <aside className="panel">
            <h2>Pay deposit</h2>
            <p>
              The deposit goes to the ReturnLock vault, not to the owner. Nobody can spend it until one of the outcomes on the left happens.
            </p>
            {isOwner && <p className="error">This is your own link. Send it to {firstName(t.renter, 'your renter')} instead.</p>}
            {error && <p className="error">{error}</p>}
            {wallet.account ? (
              <button type="button" className="btn btn-primary btn-block" onClick={pay} disabled={busy || expired || isOwner}>
                {busy ? 'Confirm in your wallet…' : `Pay ${eth(t.deposit)} ETH deposit`}
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-block" onClick={wallet.connect} disabled={wallet.connecting}>
                {wallet.connecting ? 'Connecting…' : 'Connect wallet'}
              </button>
            )}
            {wallet.error && <p className="hint">{wallet.error}</p>}
            <p className="hint">Testnet only: {chain.name} ETH, no real money.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
