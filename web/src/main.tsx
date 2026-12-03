import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from './pages/Dashboard';
import type { View } from './pages/DashboardView';
import { Detail } from './pages/Detail';
import { Landing } from './pages/Landing';
import { NewRental } from './pages/NewRental';
import { Pay } from './pages/Pay';
import { useRoute } from './router';
import { WalletProvider } from './wallet';
import './styles.css';

function App() {
  const { path, query } = useRoute();

  if (path === '/app') {
    const v = query.get('view');
    const view: View = v === 'claims' || v === 'history' ? v : 'rentals';
    return <Dashboard view={view} />;
  }
  if (path === '/new') return <NewRental />;
  if (path === '/pay') return <Pay query={query} />;
  const m = path.match(/^\/rental\/(\d+)$/);
  if (m) return <Detail key={m[1]} id={BigInt(m[1])} />;
  return <Landing />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>,
);
