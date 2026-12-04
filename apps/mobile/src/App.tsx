import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@workshop/shared';
import { api, getStoredToken, setStoredToken, getStoredRefreshToken, setStoredRefreshToken } from './services/api.js';
import { LoginPage, type SessionUser } from './pages/LoginPage.js';
import { TailorQueuePage } from './pages/TailorQueuePage.js';
import { DeliveryPage } from './pages/DeliveryPage.js';
import { QualityPage } from './pages/QualityPage.js';
import { flushOfflineMutations } from './services/offlineQueue.js';

interface MobileNotification {
  id: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [activeView, setActiveView] = useState<'queue' | 'quality' | 'delivery' | 'alerts'>('queue');
  const [notifications, setNotifications] = useState<MobileNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      void flushOfflineMutations().then(() => {
        if (user) void loadNotifications();
      });
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(async () => {
        const refreshToken = getStoredRefreshToken();
        if (!refreshToken) {
          setStoredToken(null);
          setChecking(false);
          return;
        }
        try {
          const refreshed = await api.refresh(refreshToken);
          setStoredToken(refreshed.token);
          setStoredRefreshToken(refreshed.refreshToken);
          setUser(refreshed.user);
        } catch {
          setStoredToken(null);
          setStoredRefreshToken(null);
        } finally {
          setChecking(false);
        }
      })
      .finally(() => setChecking(false));
  }, []);

  async function loadNotifications() {
    if (!user) return;
    try {
      const res = await api.listNotifications();
      setNotifications(res.notifications as MobileNotification[]);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore while offline
    }
  }

  useEffect(() => {
    if (!user) return;
    const canQueue = user.permissions.includes(PERMISSIONS.TASKS_QUEUE_READ);
    const canQc = user.permissions.includes(PERMISSIONS.QUALITY_CHECK);
    const canDelivery = user.permissions.includes(PERMISSIONS.DELIVERIES_ASSIGNED_READ);

    if (canQueue) setActiveView('queue');
    else if (canQc) setActiveView('quality');
    else if (canDelivery) setActiveView('delivery');

    void loadNotifications();
  }, [user]);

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
  const canViewQc = user.permissions.includes(PERMISSIONS.QUALITY_CHECK);
  const canViewDeliveries = user.permissions.includes(PERMISSIONS.DELIVERIES_ASSIGNED_READ);

  function handleLogout() {
    setStoredToken(null);
    setStoredRefreshToken(null);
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
          <button
            onClick={() => setActiveView('alerts')}
            style={{
              background: activeView === 'alerts' ? 'var(--primary)' : 'rgba(255,255,255,0.12)',
              color: activeView === 'alerts' ? '#1A1A1A' : '#F8F9FA',
              fontSize: '0.78rem',
              fontWeight: 600,
              padding: '6px 8px',
              borderRadius: 6,
            }}
          >
            Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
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

      {isOffline && (
        <div style={{ background: '#FFEBEE', color: 'var(--error)', padding: '8px 16px', fontSize: '0.85rem', fontWeight: 600 }}>
          No internet connection. Reconnect to sync live workshop updates.
        </div>
      )}

      {(canViewQueue || canViewQc || canViewDeliveries) && (
        <div style={{ display: 'flex', gap: 6, padding: '10px 16px 0', flexWrap: 'wrap' }}>
          {canViewQueue && (
            <button
              className={activeView === 'queue' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveView('queue')}
            >
              Tailor Queue
            </button>
          )}
          {canViewQc && (
            <button
              className={activeView === 'quality' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveView('quality')}
            >
              Quality Check
            </button>
          )}
          {canViewDeliveries && (
            <button
              className={activeView === 'delivery' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveView('delivery')}
            >
              Deliveries
            </button>
          )}
        </div>
      )}

      <main className="main-content">
        {activeView === 'alerts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.3rem' }}>Notifications</h2>
              <button
                className="btn-secondary"
                onClick={async () => {
                  await api.markAllNotificationsRead();
                  await loadNotifications();
                }}
              >
                Mark All Read
              </button>
            </div>
            {notifications.length === 0 ? (
              <div className="surface-card" style={{ color: 'var(--on-surface-variant)' }}>
                No notifications yet.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="surface-card"
                  style={{
                    background: n.readAt ? 'var(--surface)' : 'var(--primary-container)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700 }}>{n.title}</div>
                    <div style={{ fontSize: '0.88rem' }}>{n.message}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--on-surface-variant)', marginTop: 4 }}>
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {!n.readAt && (
                    <button
                      className="btn-secondary"
                      onClick={async () => {
                        await api.markNotificationRead(n.id);
                        await loadNotifications();
                      }}
                    >
                      Read
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeView === 'queue' && canViewQueue && <TailorQueuePage />}
        {activeView === 'quality' && canViewQc && <QualityPage />}
        {activeView === 'delivery' && canViewDeliveries && <DeliveryPage />}

        {!canViewQueue && !canViewQc && !canViewDeliveries && activeView !== 'alerts' && (
          <div className="surface-card">
            Your account does not have an active mobile workspace assigned. Please contact the administrator.
          </div>
        )}
      </main>
    </div>
  );
}
