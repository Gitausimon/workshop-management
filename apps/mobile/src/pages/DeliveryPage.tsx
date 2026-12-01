import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../services/api.js';

interface AssignedDelivery {
  id: string;
  status: string;
  scheduledAt: string | null;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryNotes: string | null;
  recipientName: string | null;
  items: Array<{
    id: string;
    garmentType: string;
    quantity: number;
  }>;
}

export function DeliveryPage() {
  const [deliveries, setDeliveries] = useState<AssignedDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [recipientById, setRecipientById] = useState<Record<string, string>>({});

  async function loadDeliveries() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAssignedDeliveries();
      setDeliveries(res.deliveries as AssignedDelivery[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deliveries');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDeliveries();
    const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
    const refresh = () => void loadDeliveries();
    socket.on('delivery:assigned', refresh);
    socket.on('delivery:completed', refresh);
    return () => {
      socket.disconnect();
    };
  }, []);

  async function handleAction(id: string, action: 'collect' | 'start' | 'complete') {
    setBusyId(id);
    setError(null);
    try {
      if (action === 'collect') {
        await api.collectDelivery(id);
      } else if (action === 'start') {
        await api.startDelivery(id);
      } else {
        const recipientName = (recipientById[id] || '').trim();
        if (recipientName.length < 2) {
          setError('Please enter the recipient name before confirming delivery.');
          setBusyId(null);
          return;
        }
        await api.completeDelivery(id, { recipientName });
      }
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1.3rem' }}>Assigned Deliveries</h2>
        <button className="btn-secondary" onClick={() => loadDeliveries()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="surface-card" style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="surface-card">Loading assigned deliveries...</div>
      ) : deliveries.length === 0 ? (
        <div className="surface-card" style={{ color: 'var(--on-surface-variant)' }}>
          No deliveries assigned to you yet.
        </div>
      ) : (
        deliveries.map((d) => {
          const isDone = d.status === 'DELIVERED';
          return (
            <div key={d.id} className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{d.customerName}</div>
                  <div style={{ fontSize: '0.9rem', color: 'var(--on-surface-variant)' }}>
                    {d.customerPhone}
                  </div>
                </div>
                <span className={`status-badge ${isDone ? 'done' : 'active'}`}>
                  {d.status.replace(/_/g, ' ')}
                </span>
              </div>

              <div style={{ fontSize: '0.92rem' }}>
                <strong>Address:</strong> {d.deliveryAddress}
              </div>

              {d.deliveryNotes && (
                <div style={{ fontSize: '0.88rem', background: 'var(--surface-container)', padding: '8px 10px', borderRadius: 8 }}>
                  {d.deliveryNotes}
                </div>
              )}

              <div style={{ fontSize: '0.88rem', color: 'var(--on-surface-variant)' }}>
                <strong>Items:</strong>{' '}
                {d.items.map((i) => `${i.garmentType} (x${i.quantity})`).join(', ')}
              </div>

              {d.status === 'ASSIGNED' && (
                <button
                  className="btn-primary"
                  disabled={busyId === d.id}
                  onClick={() => handleAction(d.id, 'collect')}
                >
                  Confirm Collection
                </button>
              )}

              {d.status === 'COLLECTED' && (
                <button
                  className="btn-dark"
                  disabled={busyId === d.id}
                  onClick={() => handleAction(d.id, 'start')}
                >
                  Start Delivery
                </button>
              )}

              {d.status === 'OUT_FOR_DELIVERY' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input
                    className="input-field"
                    type="text"
                    placeholder="Recipient full name"
                    value={recipientById[d.id] ?? d.customerName}
                    onChange={(e) =>
                      setRecipientById((prev) => ({ ...prev, [d.id]: e.target.value }))
                    }
                  />
                  <button
                    className="btn-primary"
                    disabled={busyId === d.id}
                    onClick={() => handleAction(d.id, 'complete')}
                  >
                    Confirm Delivered
                  </button>
                </div>
              )}

              {isDone && d.recipientName && (
                <div style={{ fontSize: '0.85rem', color: 'var(--success)', fontWeight: 600 }}>
                  Delivered to {d.recipientName}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

