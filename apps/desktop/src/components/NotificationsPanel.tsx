import type { NotificationDto } from '../types.js';

interface Props {
  notifications: NotificationDto[];
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onClose: () => void;
}

export function NotificationsPanel({ notifications, onMarkRead, onMarkAllRead, onClose }: Props) {
  return (
    <div className="card" style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '1.05rem' }}>Workshop Notifications</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={() => void onMarkAllRead()}>
            Mark All Read
          </button>
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {notifications.length === 0 ? (
        <p className="field-hint">No notifications yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
          {notifications.map((n) => (
            <div
              key={n.id}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: n.readAt ? 'var(--surface-container)' : 'var(--primary-container)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{n.title}</div>
                <div style={{ fontSize: '0.86rem' }}>{n.message}</div>
                <div className="field-hint">{new Date(n.createdAt).toLocaleString()}</div>
              </div>
              {!n.readAt && (
                <button className="btn-secondary" onClick={() => void onMarkRead(n.id)}>
                  Mark Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

