import { useEffect, useState } from 'react';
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

export function TailorQueuePage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadTasks() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTasks(mineOnly);
      setTasks(res.tasks as TaskItem[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load production queue');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTasks();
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1.3rem' }}>Production Queue</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={!mineOnly ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMineOnly(false)}
          >
            Shared Queue
          </button>
          <button
            className={mineOnly ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMineOnly(true)}
          >
            My Tasks
          </button>
        </div>
      </div>

      {error && (
        <div className="surface-card" style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="surface-card">Loading production tasks...</div>
      ) : tasks.length === 0 ? (
        <div className="surface-card" style={{ color: 'var(--on-surface-variant)' }}>
          No production tasks in this view.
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
                  {task.status.replace('_', ' ')}
                </span>
              </div>

              {task.garment.designNotes && (
                <div style={{ fontSize: '0.9rem', background: 'var(--surface-container)', padding: '8px 10px', borderRadius: 8 }}>
                  {task.garment.designNotes}
                </div>
              )}

              {task.garment.measurementSnapshot && (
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
                      Start Work
                    </button>
                  )}
                  <button
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={busyId === task.id}
                    onClick={() => updateStatus(task.id, 'COMPLETED')}
                  >
                    Mark Complete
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

