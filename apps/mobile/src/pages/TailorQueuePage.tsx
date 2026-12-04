import { FormEvent, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getStoredToken, SOCKET_BASE_URL } from '../services/api.js';
import { enqueueMutation } from '../services/offlineQueue.js';

interface TaskItem {
  id: string;
  title: string;
  status: string;
  version?: number;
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

interface MeasurementProfileOption {
  id: string;
  garmentType: string;
  units: 'cm' | 'in';
  measurements: Record<string, string | number>;
  version: number;
}

interface TaskEventItem {
  id: string;
  eventType: string;
  notes: string | null;
  createdAt: string;
  user?: { id: string; name: string } | null;
}

function parseMeasurements(text: string): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const part of text.split(',')) {
    const [k, v] = part.split(':').map((s) => s.trim());
    if (!k || !v) continue;
    const num = Number(v);
    out[k] = Number.isNaN(num) ? v : num;
  }
  return out;
}

export function TailorQueuePage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Problem/note state & history
  const [problemTaskId, setProblemTaskId] = useState<string | null>(null);
  const [problemNote, setProblemNote] = useState('');
  const [historyTaskId, setHistoryTaskId] = useState<string | null>(null);
  const [taskEvents, setTaskEvents] = useState<TaskEventItem[]>([]);

  // Worker quick order creation
  const [customerId, setCustomerId] = useState('');
  const [profiles, setProfiles] = useState<MeasurementProfileOption[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [garmentType, setGarmentType] = useState('');
  const [units, setUnits] = useState<'cm' | 'in'>('cm');
  const [measurementsText, setMeasurementsText] = useState('');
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

  useEffect(() => {
    if (!customerId || !showNewOrder) return;
    api
      .listCustomerMeasurements(customerId)
      .then((res) => setProfiles(res.measurements as MeasurementProfileOption[]))
      .catch(() => setProfiles([]));
  }, [customerId, showNewOrder]);

  // Live updates via authenticated Socket.IO
  useEffect(() => {
    const socket = io(SOCKET_BASE_URL, {
      path: '/socket.io',
      auth: { token: getStoredToken() },
      transports: ['websocket', 'polling'],
    });
    const refresh = () => void loadTasks();
    socket.on('order:created', refresh);
    socket.on('order:updated', refresh);
    socket.on('task:created', refresh);
    socket.on('task:updated', refresh);
    socket.on('quality:checked', refresh);
    return () => {
      socket.disconnect();
    };
  }, [mineOnly]);

  async function updateStatus(
    task: TaskItem,
    status: 'IN_PROGRESS' | 'PAUSED' | 'PROBLEM' | 'COMPLETED',
    noteText?: string
  ) {
    setBusyId(task.id);
    setError(null);
    try {
      await api.updateTask(task.id, {
        status,
        ...(noteText ? { notes: noteText } : {}),
        ...(task.version ? { version: task.version } : {}),
      });
      setProblemTaskId(null);
      setProblemNote('');
      await loadTasks();
    } catch (err) {
      if (!navigator.onLine) {
        enqueueMutation('PATCH', `/tasks/${task.id}`, {
          status,
          ...(noteText ? { notes: noteText } : {}),
          ...(task.version ? { version: task.version } : {}),
        });
        setProblemTaskId(null);
        setProblemNote('');
        setError('Saved offline. It will sync when connection returns.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to update task');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function toggleHistory(taskId: string) {
    if (historyTaskId === taskId) {
      setHistoryTaskId(null);
      return;
    }
    try {
      const res = await api.getTaskEvents(taskId);
      setTaskEvents(res.events as TaskEventItem[]);
      setHistoryTaskId(taskId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load task history');
    }
  }

  function handleSelectProfile(profileId: string) {
    setSelectedProfileId(profileId);
    const prof = profiles.find((p) => p.id === profileId);
    if (!prof) return;
    if (!garmentType) setGarmentType(prof.garmentType);
    setUnits(prof.units);
    setMeasurementsText(
      Object.entries(prof.measurements)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ')
    );
  }

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId) {
      setError('Please select a customer.');
      return;
    }
    const prof = profiles.find((p) => p.id === selectedProfileId);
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
            measurementSnapshot: {
              units,
              measurements: parseMeasurements(measurementsText),
              ...(prof ? { sourceProfileVersion: prof.version } : {}),
            },
          },
        ],
      });
      setGarmentType('');
      setNotes('');
      setMeasurementsText('');
      setSelectedProfileId('');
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
            <select
              className="input-field"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setSelectedProfileId('');
              }}
              required
            >
              <option value="">Choose customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
              ))}
            </select>
          </div>
          {profiles.length > 0 && (
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Saved Measurement Profile</label>
              <select className="input-field" value={selectedProfileId} onChange={(e) => handleSelectProfile(e.target.value)}>
                <option value="">Enter manually...</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.garmentType} (v{p.version}, {p.units})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Clothing Name</label>
            <input className="input-field" placeholder="e.g. Official Suit" value={garmentType} onChange={(e) => setGarmentType(e.target.value)} required />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '0.7fr 1.8fr', gap: 8 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Units</label>
              <select className="input-field" value={units} onChange={(e) => setUnits(e.target.value as 'cm' | 'in')}>
                <option value="cm">cm</option>
                <option value="in">in</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>Measurements</label>
              <input className="input-field" placeholder="bust: 90, waist: 72" value={measurementsText} onChange={(e) => setMeasurementsText(e.target.value)} />
            </div>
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
          const statusLabel =
            task.status === 'TODO'
              ? 'Waiting'
              : task.status === 'IN_PROGRESS'
                ? 'Sewing'
                : task.status === 'PAUSED'
                  ? 'Paused'
                  : task.status === 'PROBLEM'
                    ? 'Problem'
                    : 'Finished';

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
                  {statusLabel}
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
                <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                  {task.status !== 'IN_PROGRESS' && (
                    <button
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      disabled={busyId === task.id}
                      onClick={() => void updateStatus(task, 'IN_PROGRESS')}
                    >
                      Start Sewing
                    </button>
                  )}
                  {task.status === 'IN_PROGRESS' && (
                    <button
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      disabled={busyId === task.id}
                      onClick={() => void updateStatus(task, 'PAUSED')}
                    >
                      Pause
                    </button>
                  )}
                  <button
                    className="btn-secondary"
                    disabled={busyId === task.id}
                    onClick={() => setProblemTaskId(problemTaskId === task.id ? null : task.id)}
                  >
                    Problem?
                  </button>
                  <button
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={busyId === task.id}
                    onClick={() => void updateStatus(task, 'COMPLETED')}
                  >
                    Mark Finished
                  </button>
                </div>
              )}

              {problemTaskId === task.id && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input
                    className="input-field"
                    placeholder="Describe the issue or clarification needed..."
                    value={problemNote}
                    onChange={(e) => setProblemNote(e.target.value)}
                  />
                  <button
                    className="btn-dark"
                    disabled={!problemNote.trim() || busyId === task.id}
                    onClick={() => void updateStatus(task, 'PROBLEM', problemNote.trim())}
                  >
                    Send Problem Note
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn-secondary"
                style={{ alignSelf: 'flex-start', padding: '4px 10px', fontSize: '0.78rem' }}
                onClick={() => void toggleHistory(task.id)}
              >
                {historyTaskId === task.id ? 'Hide History' : 'View History'}
              </button>

              {historyTaskId === task.id && (
                <div style={{ fontSize: '0.82rem', background: 'var(--surface-container)', padding: 8, borderRadius: 8 }}>
                  {taskEvents.length === 0 ? (
                    <span>No events yet.</span>
                  ) : (
                    taskEvents.map((ev) => (
                      <div key={ev.id} style={{ marginBottom: 4 }}>
                        <strong>{ev.eventType}</strong> by {ev.user?.name || 'Staff'} ·{' '}
                        {new Date(ev.createdAt).toLocaleString()}
                        {ev.notes ? ` — ${ev.notes}` : ''}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
