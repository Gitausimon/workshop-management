import { ChangeEvent, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getStoredToken, SOCKET_BASE_URL } from '../services/api.js';
import { enqueueAttachment, enqueueMutation } from '../services/offlineQueue.js';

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
  const [info, setInfo] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [recipientById, setRecipientById] = useState<Record<string, string>>({});
  const [failingId, setFailingId] = useState<string | null>(null);
  const [failReason, setFailReason] = useState('');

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
    const socket = io(SOCKET_BASE_URL, {
      path: '/socket.io',
      auth: { token: getStoredToken() },
      transports: ['websocket', 'polling'],
    });
    const refresh = () => void loadDeliveries();
    socket.on('delivery:assigned', refresh);
    socket.on('delivery:completed', refresh);
    socket.on('delivery:failed', refresh);
    return () => {
      socket.disconnect();
    };
  }, []);

  async function handleAction(id: string, action: 'collect' | 'start' | 'complete' | 'fail') {
    setBusyId(id);
    setError(null);
    setInfo(null);
    try {
      if (action === 'collect') {
        await api.collectDelivery(id);
      } else if (action === 'start') {
        await api.startDelivery(id);
      } else if (action === 'fail') {
        if (failReason.trim().length < 3) {
          setError('Please enter a reason why the delivery could not be completed.');
          setBusyId(null);
          return;
        }
        await api.failDelivery(id, { reason: failReason.trim() });
        setFailingId(null);
        setFailReason('');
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
      if (!navigator.onLine) {
        const path = action === 'collect'
          ? `/deliveries/${id}/collect`
          : action === 'start'
            ? `/deliveries/${id}/start`
            : action === 'fail'
              ? `/deliveries/${id}/failed`
              : `/deliveries/${id}/complete`;
        const body = action === 'fail'
          ? { reason: failReason.trim() }
          : action === 'complete'
            ? { recipientName: (recipientById[id] || '').trim() }
            : {};
        enqueueMutation('POST', path, body);
        setInfo('Saved offline. It will sync when connection returns.');
      } else {
        setError(err instanceof Error ? err.message : 'Action failed');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleUploadProof(deliveryId: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyId(deliveryId);
    setError(null);
    try {
      await api.uploadAttachment('delivery', deliveryId, file);
      setInfo(`Proof photo "${file.name}" uploaded.`);
    } catch (err) {
      if (!navigator.onLine) {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const comma = result.indexOf(',');
          enqueueAttachment(`/attachments/delivery/${deliveryId}`, {
            name: file.name,
            type: file.type,
            base64: comma >= 0 ? result.slice(comma + 1) : result,
          });
          setInfo(`Proof photo "${file.name}" saved offline. It will upload after reconnect.`);
        };
        reader.readAsDataURL(file);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to upload proof photo');
      }
    } finally {
      setBusyId(null);
      e.target.value = '';
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1.3rem' }}>Assigned Deliveries</h2>
        <button className="btn-secondary" onClick={() => void loadDeliveries()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="surface-card" style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
          {error}
        </div>
      )}
      {info && (
        <div className="surface-card" style={{ borderColor: 'var(--success)', color: 'var(--success)' }}>
          {info}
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
          const isFailed = d.status === 'FAILED';
          return (
            <div key={d.id} className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{d.customerName}</div>
                  <div style={{ fontSize: '0.9rem', color: 'var(--on-surface-variant)' }}>
                    {d.customerPhone}
                  </div>
                </div>
                <span
                  className={`status-badge ${isDone ? 'done' : 'active'}`}
                  style={isFailed ? { background: '#FFEBEE', color: 'var(--error)' } : undefined}
                >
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
                  onClick={() => void handleAction(d.id, 'collect')}
                >
                  Confirm Collection
                </button>
              )}

              {d.status === 'COLLECTED' && (
                <button
                  className="btn-dark"
                  disabled={busyId === d.id}
                  onClick={() => void handleAction(d.id, 'start')}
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
                  <label className="btn-secondary" style={{ textAlign: 'center', display: 'block' }}>
                    Attach Delivery Proof Photo (Optional)
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleUploadProof(d.id, e)}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn-primary"
                      style={{ flex: 1 }}
                      disabled={busyId === d.id}
                      onClick={() => void handleAction(d.id, 'complete')}
                    >
                      Confirm Delivered
                    </button>
                    <button
                      className="btn-secondary"
                      disabled={busyId === d.id}
                      onClick={() => setFailingId(failingId === d.id ? null : d.id)}
                    >
                      Failed
                    </button>
                  </div>
                </div>
              )}

              {failingId === d.id && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input
                    className="input-field"
                    placeholder="Reason delivery could not be completed..."
                    value={failReason}
                    onChange={(e) => setFailReason(e.target.value)}
                  />
                  <button
                    className="btn-dark"
                    disabled={busyId === d.id}
                    onClick={() => void handleAction(d.id, 'fail')}
                  >
                    Submit Failed Delivery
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
