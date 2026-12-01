import { FormEvent, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../services/api.js';

interface TaskItem {
  id: string;
  title: string;
  status: string;
  internalDeadline: string | null;
  assignedTo: { id: string; name: string } | null;
  garment: {
    id: string;
    garmentType: string;
    quantity: number;
    designNotes: string | null;
    productionStatus: string;
    measurementSnapshot?: {
      units: string;
      measurements: Record<string, string | number>;
    } | null;
    order: {
      id: string;
      customerDeadline: string;
      customer: { id: string; name: string };
    };
  };
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string;
}

export function TailorQueuePage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Worker quick order creation
  const [customerId, setCustomerId] = useState('');
  const [garmentType, setGarmentType] = useState('');
  const [deadline, setDeadline] = useState(() =>
    new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  );
  const [price, setPrice] = useState('5000');
  const [notes, setNotes] = useState('');

  async function loadTasks() {
    setLoading(true);
    setError(null);
    try {
      const [tRes, cRes] = await Promise.all([api.listTasks(mineOnly), api.listCustomers()]);
      setTasks(tRes.tasks as TaskItem[]);
      const loadedCust = cRes.customers as CustomerOption[];
      setCustomers(loadedCust);
      if (!customerId && loadedCust.length > 0) {
        setCustomerId(loadedCust[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load production queue');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTasks();
  }, [mineOnly]);

  // Live updates via Socket.IO
  useEffect(() => {
    const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
    const refresh = () => void loadTasks();
    socket.on('order:created', refresh);
    socket.on('task:created', refresh);
    socket.on('task:updated', refresh);
    socket.on('quality:checked', refresh);
    return () => {
      socket.disconnect();
    };
  }, [mineOnly]);

  async function updateStatus(taskId: string, status: 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED') {
    setBusyId(taskId);
    try {
      await api.updateTask(taskId, { status });
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) {
      setError('Please select a customer.');
      return;
    }
    try {
      await api.createOrder({
        customerId,
        customerDeadline: new Date(`${deadline}T17:00:00Z`).toISOString(),
        totalAmount: Number(price) || 0,
        garments: [
          {
            garmentType: garmentType.trim(),
            quantity: 1,
            designNotes: notes.trim() || undefined,
            fulfilmentMethod: 'DELIVERY',
            measurementSnapshot: { units: 'cm', measurements: {} },
          },
        ],
      });
      setGarmentType('');
      setNotes('');
      setShowNewOrder(false);
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create order');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ fontSize: '1.3rem' }}>Tailor Queue</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={!mineOnly ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMineOnly(false)}
          >
            All Jobs
          </button>
          <button
            className={mineOnly ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMineOnly(true)}
          >
            My Jobs
          </button>
          <button className="btn-dark" onClick={() => setShowNewOrder((v) => !v)}>
            {showNewOrder ? 'Close' : '+ New Order'}
          </button>
        </div>
      </div>

      {showNewOrder && (
        <form className="surface-card" onSubmit={handleCreateOrder} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700 }}>Add New Clothes Order</div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Customer</label>
            <select className="input-field" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">Choose customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Clothing Name</label>
            <input className="input-field" placeholder="e.g. Official Suit" value={garmentType} onChange={(e) => setGarmentType(e.target.value)} required />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Due Date</label>
              <input className="input-field" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Price (KES)</label>
              <input className="input-field" type="number" value={price} onChange={(e) => setPrice(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Notes (Optional)</label>
            <input className="input-field" placeholder="Fabric or style details" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <button className="btn-primary" type="submit">Save Order to Queue</button>
        </form>
      )}

      {error && (
        <div className="surface-card" style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="surface-card">Loading workshop jobs...</div>
      ) : tasks.length === 0 ? (
        <div className="surface-card" style={{ color: 'var(--on-surface-variant)' }}>
          No jobs in this view.
        </div>
      ) : (
        tasks.map((task) => {
          const isDone = task.status === 'COMPLETED';
          return (
            <div key={task.id} className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{task.title}</div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
                    {task.garment.order.customer.name} · Due{' '}
                    {new Date(task.garment.order.customerDeadline).toLocaleDateString()}
                  </div>
                </div>
                <span className={`status-badge ${isDone ? 'done' : task.status === 'IN_PROGRESS' ? 'active' : ''}`}>
                  {task.status === 'TODO' ? 'Waiting' : task.status === 'IN_PROGRESS' ? 'Sewing' : 'Finished'}
                </span>
              </div>

              {task.garment.designNotes && (
                <div style={{ fontSize: '0.9rem', background: 'var(--surface-container)', padding: '8px 10px', borderRadius: 8 }}>
                  {task.garment.designNotes}
                </div>
              )}

              {task.garment.measurementSnapshot && Object.keys(task.garment.measurementSnapshot.measurements).length > 0 && (
                <div style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
                  <strong>Measurements ({task.garment.measurementSnapshot.units}):</strong>{' '}
                  {Object.entries(task.garment.measurementSnapshot.measurements)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(' · ')}
                </div>
              )}

              {!isDone && (
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  {task.status !== 'IN_PROGRESS' && (
                    <button
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      disabled={busyId === task.id}
                      onClick={() => updateStatus(task.id, 'IN_PROGRESS')}
                    >
                      Start Sewing
                    </button>
                  )}
                  <button
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={busyId === task.id}
                    onClick={() => updateStatus(task.id, 'COMPLETED')}
                  >
                    Mark Finished
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
