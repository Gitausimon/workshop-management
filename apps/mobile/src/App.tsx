import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@workshop/shared';
import { api, getStoredToken, setStoredToken } from './services/api.js';
import { LoginPage, type SessionUser } from './pages/LoginPage.js';
import { TailorQueuePage } from './pages/TailorQueuePage.js';
import { DeliveryPage } from './pages/DeliveryPage.js';

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <div className="app-shell" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <p style={{ color: 'var(--on-surface-variant)' }}>Loading Styles by Gathoni...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  const canViewQueue = user.permissions.includes(PERMISSIONS.TASKS_QUEUE_READ);
  const canViewDeliveries = user.permissions.includes(PERMISSIONS.DELIVERIES_ASSIGNED_READ);

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-brand">
          <img src="/logo.svg" alt="" style={{ width: 28, height: 28, borderRadius: '50%' }} />
          <div>
            <div className="top-bar-title">Styles by Gathoni</div>
            <div style={{ fontSize: '0.75rem', opacity: 0.75 }}>{user.name}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="role-pill">{user.roles[0] || 'Staff'}</span>
          <button
            onClick={handleLogout}
            style={{
              background: 'transparent',
              color: '#F8F9FA',
              fontSize: '0.8rem',
              padding: '6px 8px',
              border: '1px solid rgba(255,255,255,0.25)',
              borderRadius: 6,
            }}
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="main-content">
        {canViewQueue && <TailorQueuePage />}
        {canViewDeliveries && !canViewQueue && <DeliveryPage />}
        {!canViewQueue && !canViewDeliveries && (
          <div className="surface-card">
            Your account does not have an active mobile workspace assigned. Please contact the administrator.
          </div>
        )}
      </main>
    </div>
  );
}

