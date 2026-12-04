import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getStoredToken, SOCKET_BASE_URL } from '../services/api.js';
import { enqueueMutation } from '../services/offlineQueue.js';

interface OrderForQc {
  id: string;
  customerDeadline: string;
  customer: { id: string; name: string };
  garments: Array<{
    id: string;
    garmentType: string;
    quantity: number;
    productionStatus: string;
    qualityStatus: string;
  }>;
}

export function QualityPage() {
  const [orders, setOrders] = useState<OrderForQc[]>([]);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listOrders();
      setOrders(res.orders as OrderForQc[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load garments for inspection');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const socket = io(SOCKET_BASE_URL, {
      path: '/socket.io',
      auth: { token: getStoredToken() },
      transports: ['websocket', 'polling'],
    });
    const refresh = () => void load();
    socket.on('task:updated', refresh);
    socket.on('quality:checked', refresh);
    return () => {
      socket.disconnect();
    };
  }, []);

  async function inspect(garmentId: string, result: 'PASSED' | 'FAILED') {
    setBusyId(garmentId);
    setError(null);
    try {
      await api.submitQualityCheck(garmentId, {
        result,
        notes: (notesById[garmentId] || '').trim() || undefined,
      });
      await load();
    } catch (err) {
      if (!navigator.onLine) {
        enqueueMutation('POST', `/garments/${garmentId}/quality-checks`, {
          result,
          notes: (notesById[garmentId] || '').trim() || undefined,
        });
        setError('Inspection saved offline. It will sync when connection returns.');
      } else {
        setError(err instanceof Error ? err.message : 'Quality check failed');
      }
    } finally {
      setBusyId(null);
    }
  }

  const awaitingQc = orders.flatMap((o) =>
    o.garments
      .filter((g) => g.productionStatus === 'COMPLETED' && g.qualityStatus === 'PENDING')
      .map((g) => ({ order: o, garment: g }))
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1.3rem' }}>Quality Control</h2>
        <button className="btn-secondary" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="surface-card" style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="surface-card">Loading garments ready for inspection...</div>
      ) : awaitingQc.length === 0 ? (
        <div className="surface-card" style={{ color: 'var(--on-surface-variant)' }}>
          No finished garments waiting for inspection right now.
        </div>
      ) : (
        awaitingQc.map(({ order, garment }) => (
          <div key={garment.id} className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                {garment.garmentType} (x{garment.quantity})
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
                {order.customer.name} · Due {new Date(order.customerDeadline).toLocaleDateString()}
              </div>
            </div>
            <input
              className="input-field"
              placeholder="Inspection notes (stitching, fit, finishing)..."
              value={notesById[garment.id] || ''}
              onChange={(e) => setNotesById((prev) => ({ ...prev, [garment.id]: e.target.value }))}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn-primary"
                style={{ flex: 1 }}
                disabled={busyId === garment.id}
                onClick={() => void inspect(garment.id, 'PASSED')}
              >
                Pass Inspection
              </button>
              <button
                className="btn-secondary"
                style={{ flex: 1 }}
                disabled={busyId === garment.id}
                onClick={() => void inspect(garment.id, 'FAILED')}
              >
                Return for Rework
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

