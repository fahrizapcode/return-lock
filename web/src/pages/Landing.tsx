import { useEffect, useRef, useState } from 'react';
import { addressUrl, links, vaultAddress } from '../config';
import { href } from '../router';
import { DashboardView, type RowVM } from './DashboardView';

const SAMPLE_ROWS: RowVM[] = [
  { id: '14', item: 'Canon EOS R50', party: 'Rafi Pratama', deposit: '0.20', status: 'Out', deadline: 'Due back Dec 6, 14:00', action: 'Confirm return', primary: true, to: '' },
  { id: '13', item: 'Sony FX30 kit', party: 'Sekar Ayu', deposit: '0.15', status: 'Claim open', deadline: 'Sekar has 1d 4h to reply', action: 'View', primary: false, to: '' },
  { id: '11', item: 'DJI RS 3 Mini', party: 'Bagas Wibowo', deposit: '0.10', status: 'Disputed', deadline: 'Splits in 2h 41m', action: 'View', primary: false, to: '' },
  { id: '9', item: 'Rode Wireless GO II', party: 'Nadia Putri', deposit: '0.10', status: 'Settled', deadline: 'Refunded automatically', action: 'View', primary: false, to: '' },
];

function Preview() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.71);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / 1440));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="preview-frame">
      <div ref={ref} className="preview-clip" role="img" aria-label="ReturnLock dashboard preview" style={{ height: Math.min(540, 760 * scale) }}>
        <div className="preview-scale" style={{ transform: `scale(${scale})` }} aria-hidden="true">
          <DashboardView
            preview
            view="rentals"
            role="owner"
            onRole={() => {}}
            rows={SAMPLE_ROWS}
            claimsCount={2}
            heldLabel="Held for 3 open rentals"
            held="0.45"
            countdown="02:41:08"
            nextLine="DJI RS 3 Mini. The dispute is unresolved, so the claim splits 50/50."
            account={
              <div className="account">
                <span className="avatar">SL</span>
                <span className="account-text">
                  <b>Studio Lensa</b>
                  <span className="num">0x7a1…c9f2</span>
                </span>
              </div>
            }
          />
        </div>
      </div>
    </div>
  );
}

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

export function Landing() {
  return (
    <div style={{ overflow: 'hidden' }}>
      <section className="l-top">
        <div className="wrap">
          <header className="l-header">
            <a className="l-brand" href={href('/')}>
              <span className="mark">
                <img src="./logo-mark.png" alt="" />
              </span>
              <b>
                return<span>lock</span>
              </b>
            </a>
            <nav className="l-nav" aria-label="Main">
              <button type="button" onClick={() => scrollTo('how')}>
                How it works
              </button>
              <button type="button" onClick={() => scrollTo('rule')}>
                The rule
              </button>
            </nav>
            <a className="l-open" href={href('/app')}>
              Open app
            </a>
          </header>

          <div className="hero">
            <h1>
              Rental deposits
              <br />
              <span>that settle themselves.</span>
            </h1>
            <p>The deposit sits in a smart contract. When someone goes quiet, the deadline settles it, not whoever holds the money.</p>
            <div className="hero-cta">
              <a className="btn btn-primary btn-lg" href={href('/new')}>
                Create a rental
              </a>
              <button type="button" className="btn btn-outline btn-lg" onClick={() => scrollTo('how')}>
                How it works
              </button>
            </div>
          </div>

          <Preview />
        </div>
      </section>

      <section className="trust">
        <div className="wrap">
          <span>Deposit held by a contract, not a person</span>
          <span className="sep" aria-hidden="true">·</span>
          <span>Refunds without asking</span>
          <span className="sep" aria-hidden="true">·</span>
          <span>Every step is a public transaction</span>
        </div>
      </section>

      <section id="how" className="wrap how">
        <h2>
          Send a link. Get paid back. <span>Or just wait.</span>
        </h2>
        <ol className="steps">
          <li>
            <div className="step-art">
              <svg aria-hidden="true" viewBox="0 0 280 200">
                <rect x="104" y="28" width="72" height="140" rx="16" fill="#0A1A4A" />
                <rect x="111" y="42" width="58" height="112" rx="8" fill="#FFFFFF" />
                <rect x="119" y="58" width="42" height="22" rx="7" fill="#0A4DFF" />
                <rect x="119" y="88" width="30" height="16" rx="6" fill="#DCE4FB" />
                <rect x="119" y="112" width="42" height="8" rx="4" fill="#EEF3FF" />
                <g transform="rotate(-45 212 72)">
                  <rect x="186" y="60" width="34" height="24" rx="12" fill="none" stroke="#0A4DFF" strokeWidth="7" />
                  <rect x="206" y="60" width="34" height="24" rx="12" fill="none" stroke="#0A1A4A" strokeWidth="7" />
                </g>
              </svg>
            </div>
            <div className="step-text">
              <span className="num">01</span>
              <h3>Owner shares a link</h3>
              <p>Set the deposit and return date, then send it on WhatsApp or show a QR.</p>
            </div>
          </li>
          <li>
            <div className="step-art">
              <svg aria-hidden="true" viewBox="0 0 280 200">
                <rect x="82" y="72" width="116" height="100" rx="18" fill="#0A1A4A" />
                <rect x="112" y="64" width="56" height="10" rx="5" fill="#0A4DFF" />
                <circle cx="140" cy="122" r="26" fill="none" stroke="#6E93FF" strokeWidth="6" />
                <path d="M140 104 V112 M158 122 H150 M140 140 V132 M122 122 H130" stroke="#6E93FF" strokeWidth="5" strokeLinecap="round" />
                <circle cx="140" cy="30" r="18" fill="#FFFFFF" stroke="#0A4DFF" strokeWidth="4" />
                <path d="M140 18 L148 30 L140 34 L132 30 Z M132 33 L140 43 L148 33 L140 37 Z" fill="#0A1A4A" />
                <path d="M112 26 H100 M114 40 H96 M168 26 H180" stroke="#B9CCFF" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </div>
            <div className="step-text">
              <span className="num">02</span>
              <h3>Renter locks the deposit</h3>
              <p>One tap. Nobody can spend it, not the owner and not ReturnLock.</p>
            </div>
          </li>
          <li>
            <div className="step-art">
              <svg aria-hidden="true" viewBox="0 0 280 200">
                <circle cx="112" cy="104" r="46" fill="#0A1A4A" />
                <circle cx="112" cy="104" r="36" fill="none" stroke="#6E93FF" strokeWidth="4" strokeDasharray="2 9" strokeLinecap="round" />
                <path d="M112 104 V80 M112 104 L128 114" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
                <path d="M150 70 Q190 52 204 86" fill="none" stroke="#0A4DFF" strokeWidth="7" strokeLinecap="round" />
                <path d="M194 84 L206 92 L212 78" fill="none" stroke="#0A4DFF" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="206" cy="122" r="26" fill="#0A4DFF" />
                <path d="M206 106 L216 122 L206 128 L196 122 Z M196 126 L206 139 L216 126 L206 132 Z" fill="#FFFFFF" />
              </svg>
            </div>
            <div className="step-text">
              <span className="num">03</span>
              <h3>It always ends paid out</h3>
              <p>Confirm, claim, or do nothing. The money never gets stuck.</p>
            </div>
          </li>
        </ol>
      </section>

      <section id="rule" className="rule">
        <div className="wrap">
          <div className="rule-intro">
            <h2>
              Silence means <span>agreement.</span>
            </h2>
            <p>Nobody can hold a deposit hostage by not replying. A Reactive contract watches every deadline and settles it on its own.</p>
          </div>
          <dl>
            <div>
              <dt>Owner stays silent after the return date</dt>
              <dd>Renter is refunded</dd>
            </div>
            <div>
              <dt>Renter stays silent on a claim</dt>
              <dd>Claim is paid</dd>
            </div>
            <div>
              <dt>A dispute nobody resolves</dt>
              <dd>Split 50/50</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="wrap closing">
        <div className="closing-text">
          <h2>Your next rental, without the drawer full of KTPs.</h2>
          <a className="btn btn-primary btn-lg" href={href('/new')}>
            Create a rental
          </a>
          <small>Testnet preview on Base Sepolia. No real money moves.</small>
        </div>
        <div className="closing-art">
          <div>
            <img src="./logo-large.png" alt="ReturnLock logo" />
          </div>
        </div>
      </section>

      <footer className="wrap l-footer">
        <span>ReturnLock · Reactive Omni Buildathon</span>
        {links.github && <a href={links.github}>GitHub</a>}
        {vaultAddress && addressUrl(vaultAddress) && <a href={addressUrl(vaultAddress)!}>Contracts</a>}
        {links.video && <a href={links.video}>Demo video</a>}
      </footer>
    </div>
  );
}
