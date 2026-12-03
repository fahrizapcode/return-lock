import type { ReactNode } from 'react';
import { chain, vaultAddress } from './config';
import { shortAddr } from './format';
import { DOT } from './model';
import { href } from './router';
import { useWallet } from './wallet';

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <a className="brand" href={href(to)}>
      <img src="./logo-mark.png" alt="" />
      <b>
        return<span>lock</span>
      </b>
    </a>
  );
}

export function Dot({ label }: { label: string }) {
  return <span className="dot" aria-hidden="true" style={{ background: DOT[label] ?? '#B4BCCD' }} />;
}

export function StatusText({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <span className="status">
      <Dot label={label} />
      {children ?? label}
    </span>
  );
}

/** Connected account, a dev-account picker on anvil, or a connect button. */
export function AccountBox() {
  const w = useWallet();
  if (w.devAccounts.length > 0) {
    return (
      <div className="account">
        <span className="avatar" aria-hidden="true">
          {w.account ? w.account.slice(2, 4).toUpperCase() : '?'}
        </span>
        <span className="account-text">
          <b>Test account</b>
          <select aria-label="Test account" value={w.account ?? ''} onChange={(e) => w.selectDev(e.target.value as `0x${string}`)}>
            {w.devAccounts.map((a, i) => (
              <option key={a} value={a}>
                #{i} {shortAddr(a)}
              </option>
            ))}
          </select>
        </span>
      </div>
    );
  }
  if (w.account) {
    return (
      <div className="account">
        <span className="avatar" aria-hidden="true">
          {w.account.slice(2, 4).toUpperCase()}
        </span>
        <span className="account-text">
          <b>Connected</b>
          <span className="num">{shortAddr(w.account)}</span>
        </span>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button type="button" className="btn btn-dark btn-sm" onClick={w.connect} disabled={w.connecting}>
        {w.connecting ? 'Connecting…' : 'Connect wallet'}
      </button>
      {w.error && <span className="hint">{w.error}</span>}
    </div>
  );
}

/** Shown on app pages until the vault address is configured. */
export function SetupNotice() {
  if (vaultAddress) return null;
  return (
    <div className="notice">
      The vault is not configured yet. Deploy <code>RentalVault</code>, then put its address in{' '}
      <code>web/.env.local</code> as <code>VITE_VAULT_ADDRESS</code> and restart <code>npm run dev</code>. Network:{' '}
      {chain.name}.
    </div>
  );
}

export function NeedWallet({ children }: { children?: ReactNode }) {
  const w = useWallet();
  return (
    <div className="empty">
      <span>{children ?? 'Connect your wallet to see your rentals.'}</span>
      {w.devAccounts.length === 0 && (
        <button type="button" className="btn btn-primary" onClick={w.connect} disabled={w.connecting}>
          {w.connecting ? 'Connecting…' : 'Connect wallet'}
        </button>
      )}
      {w.error && <span className="hint">{w.error}</span>}
    </div>
  );
}

export function TxLink({ url, children }: { url: string | null; children: ReactNode }) {
  if (!url) return <span className="pending">{children}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function MobileNav({ current, claims }: { current?: 'rentals' | 'claims' | 'history'; claims?: number }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      <a href={href('/app')} aria-current={current === 'rentals' ? 'page' : undefined}>
        Rentals
      </a>
      <a href={href('/app?view=claims')} aria-current={current === 'claims' ? 'page' : undefined}>
        Claims{claims ? <span className="count num">{claims}</span> : null}
      </a>
      <a href={href('/app?view=history')} aria-current={current === 'history' ? 'page' : undefined}>
        History
      </a>
    </nav>
  );
}
