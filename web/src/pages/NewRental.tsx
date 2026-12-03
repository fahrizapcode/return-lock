import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { parseEther } from 'viem';
import { AccountBox, MobileNav, SetupNotice } from '../components';
import { firstName, when } from '../format';
import { href } from '../router';
import { useWallet } from '../wallet';

const WINDOWS = [
  { s: 300, label: '5 min (demo)' },
  { s: 3600, label: '1 hour' },
  { s: 86400, label: '24 hours' },
  { s: 259200, label: '3 days' },
];

function defaultReturn(): string {
  const d = new Date(Date.now() + 2 * 86400_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function buildPayLink(p: { owner: string; depositWei: bigint; returnBy: number; window: number; item: string; renter: string }) {
  const q = new URLSearchParams({
    o: p.owner,
    d: p.depositWei.toString(),
    r: String(p.returnBy),
    w: String(p.window),
  });
  if (p.item) q.set('i', p.item);
  if (p.renter) q.set('n', p.renter);
  const base = window.location.href.split('#')[0];
  return `${base}#/pay?${q.toString()}`;
}

export function NewRental() {
  const wallet = useWallet();
  const [item, setItem] = useState('');
  const [renter, setRenter] = useState('');
  const [deposit, setDeposit] = useState('0.01');
  const [returnAt, setReturnAt] = useState(defaultReturn);
  const [win, setWin] = useState(86400);
  const [link, setLink] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const who = firstName(renter, 'Your renter');
  const returnBy = Math.floor(new Date(returnAt).getTime() / 1000);
  const depositOk = /^\d*\.?\d+$/.test(deposit.trim()) && Number(deposit) > 0;
  const depText = depositOk ? `${deposit.trim()} ETH` : '— ETH';

  // Any edit invalidates the link that was already made.
  useEffect(() => {
    setLink(null);
    setQr(null);
  }, [item, renter, deposit, returnAt, win, wallet.account]);

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, { margin: 1, width: 288, color: { dark: '#0A1A4A', light: '#FFFFFF' } }).then(setQr, () => setQr(null));
  }, [link]);

  const create = async () => {
    setError(null);
    if (!wallet.account) {
      await wallet.connect();
      return;
    }
    if (!item.trim()) return setError('Name the item so your renter knows what the deposit is for.');
    if (!depositOk) return setError('Enter a deposit above 0, for example 0.01.');
    if (!Number.isFinite(returnBy) || returnBy <= Date.now() / 1000 + 60) return setError('The return date must be in the future.');
    setLink(
      buildPayLink({ owner: wallet.account, depositWei: parseEther(deposit.trim()), returnBy, window: win, item: item.trim(), renter: renter.trim() }),
    );
  };

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const waText = link ? `Deposit for ${item.trim() || 'the rental'} via ReturnLock: ${link}` : '';

  return (
    <div className="page with-nav">
      <div className="page-inner">
        <header className="page-head ruled">
          <div className="top-bar">
            <a className="back" href={href('/app')}>
              ← Rentals
            </a>
            <AccountBox />
          </div>
          <h1>New rental</h1>
          <p>Set the terms and send the link. Your renter pays the deposit from it.</p>
        </header>

        <SetupNotice />

        <div className="split">
          <form
            className="form split-main"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <div className="form-grid">
              <label className="field">
                Item
                <input className="input" type="text" value={item} onChange={(e) => setItem(e.target.value)} placeholder="Canon EOS R50 + 18-45mm" maxLength={140} />
              </label>
              <label className="field">
                Renter name
                <input className="input" type="text" value={renter} onChange={(e) => setRenter(e.target.value)} placeholder="Rafi Pratama" maxLength={140} />
              </label>
              <label className="field">
                Deposit
                <span className="input-wrap">
                  <input className="num" type="text" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(',', '.'))} />
                  <span>ETH</span>
                </span>
              </label>
              <label className="field">
                Return by
                <input className="input num" type="datetime-local" value={returnAt} onChange={(e) => setReturnAt(e.target.value)} />
              </label>
            </div>

            <fieldset>
              <legend>Response window</legend>
              <div className="seg" role="group" style={{ alignSelf: 'flex-start' }}>
                {WINDOWS.map((w) => (
                  <button key={w.s} type="button" aria-pressed={win === w.s} onClick={() => setWin(w.s)} style={{ height: 38, padding: '0 16px' }}>
                    {w.label}
                  </button>
                ))}
              </div>
              <p className="hint">Time each side has to act after the return date and after a claim. Silence counts as agreement.</p>
            </fieldset>

            <dl className="terms">
              <div>
                <dt>You confirm the return</dt>
                <dd>
                  {who} gets {depText}
                </dd>
              </div>
              <div>
                <dt>You stay silent until {Number.isFinite(returnBy) ? when(returnBy + win) : '…'}</dt>
                <dd>
                  {who} gets {depText}
                </dd>
              </div>
              <div>
                <dt>You report damage</dt>
                <dd>Up to {depText} to you</dd>
              </div>
            </dl>

            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start', padding: '0 28px' }}>
              {wallet.account ? 'Create rental link' : 'Connect wallet to create link'}
            </button>
          </form>

          <aside className="panel" style={{ gap: 20 }}>
            <h2>Send to {firstName(renter, 'your renter')}</h2>
            {link ? (
              <>
                <div className="share-link">
                  <span className="num" title={link}>
                    {link.replace(/^https?:\/\//, '')}
                  </span>
                  <button type="button" className="btn btn-dark btn-sm" onClick={copy}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {qr ? <img className="qr" src={qr} alt="QR code of the rental link" /> : <div className="qr-empty">QR code</div>}
                <div className="row-actions">
                  <a className="btn btn-outline btn-sm" href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer">
                    Share on WhatsApp
                  </a>
                </div>
              </>
            ) : (
              <div className="qr-empty">The link and QR code appear here.</div>
            )}
            <p>
              {firstName(renter, 'Your renter')} opens the link, sees the item, deposit and return date, and taps Pay deposit. No address to type.
            </p>
          </aside>
        </div>
      </div>
      <MobileNav />
    </div>
  );
}
