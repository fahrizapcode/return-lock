import type { ReactNode } from 'react';
import { Brand, MobileNav, StatusText } from '../components';
import type { Role } from '../model';
import { href } from '../router';

export type View = 'rentals' | 'claims' | 'history';

export type RowVM = {
  id: string;
  item: string;
  party: string;
  deposit: string;
  status: string;
  deadline: string;
  action: string;
  primary: boolean;
  to: string;
};

export type DashboardProps = {
  view: View;
  role: Role;
  onRole: (r: Role) => void;
  rows: RowVM[];
  claimsCount: number;
  heldLabel: string;
  held: string;
  countdown: string;
  nextLine: string;
  account: ReactNode;
  footer?: ReactNode;
  /** shown instead of the table, e.g. connect wallet / setup notice */
  body?: ReactNode;
  empty?: ReactNode;
  /** static preview on the landing page: links do nothing */
  preview?: boolean;
};

const TITLES: Record<View, string> = { rentals: 'Rentals', claims: 'Claims', history: 'History' };

export function DashboardView(p: DashboardProps) {
  const link = (to: string) => (p.preview ? undefined : href(to));
  const open = (to: string) => {
    if (!p.preview) window.location.hash = to;
  };

  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <Brand to={p.preview ? '/' : '/'} />
        <div className="side-nav">
          <a href={link('/app')} aria-current={p.view === 'rentals' ? 'page' : undefined}>
            Rentals
          </a>
          <a href={link('/app?view=claims')} aria-current={p.view === 'claims' ? 'page' : undefined}>
            Claims{p.claimsCount > 0 && <span className="count num">{p.claimsCount}</span>}
          </a>
          <a href={link('/app?view=history')} aria-current={p.view === 'history' ? 'page' : undefined}>
            History
          </a>
        </div>
        <div className="side-foot">{p.account}</div>
      </nav>

      <main className="main">
        <header className="main-head">
          <h1>{TITLES[p.view]}</h1>
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={p.role === 'owner'} onClick={() => p.onRole('owner')}>
              Lending
            </button>
            <button type="button" aria-pressed={p.role === 'renter'} onClick={() => p.onRole('renter')}>
              Renting
            </button>
          </div>
          <a className="btn btn-dark btn-sm" style={{ height: 42, padding: '0 18px', fontSize: 14 }} href={link('/new')}>
            New rental
          </a>
        </header>
        <div className="mobile-account">{p.account}</div>

        {p.body ?? (
          <>
            {p.view === 'rentals' && (
              <section className="figures">
                <div className="figure">
                  <span>{p.heldLabel}</span>
                  <span className="figure-value num">
                    {p.held}
                    <small> ETH</small>
                  </span>
                </div>
                <div className="figure">
                  <span>Next settles by itself in</span>
                  <span className="figure-value blue num">{p.countdown}</span>
                </div>
                <p>{p.nextLine}</p>
              </section>
            )}

            {p.rows.length === 0 ? (
              p.empty
            ) : (
              <section className="table-wrap">
                <table className="rentals">
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th scope="col">{p.role === 'owner' ? 'Renter' : 'Owner'}</th>
                      <th scope="col" className="right">
                        Deposit (ETH)
                      </th>
                      <th scope="col">Status</th>
                      <th scope="col">
                        <span className="sr-only">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map((r) => (
                      <tr key={r.id} className="row" onClick={() => open(r.to)}>
                        <td>
                          <span className="cell-stack">
                            <b>{r.item}</b>
                            <span className="cell-sub num">#{r.id}</span>
                          </span>
                        </td>
                        <td style={{ color: 'var(--ink-2)' }}>{r.party}</td>
                        <td className="right num" style={{ fontWeight: 600 }}>
                          {r.deposit}
                        </td>
                        <td>
                          <span className="cell-stack">
                            <StatusText label={r.status} />
                            <span className="cell-sub num">{r.deadline}</span>
                          </span>
                        </td>
                        <td>
                          <a
                            href={link(r.to)}
                            onClick={(e) => e.stopPropagation()}
                            className={r.primary ? 'btn btn-primary btn-sm' : 'link-action'}
                          >
                            {r.action}
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </>
        )}

        {p.footer}
      </main>
      {!p.preview && <MobileNav current={p.view} claims={p.claimsCount} />}
    </div>
  );
}
