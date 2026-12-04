import type { OutboxOp } from '../services/api.js';

interface Props {
  conflicts: OutboxOp[];
  onDismiss: (operationId: string) => Promise<void>;
  onRetry: (operationId: string) => Promise<void>;
  onClose: () => void;
}

export function SyncConflictModal({ conflicts, onDismiss, onRetry, onClose }: Props) {
  return (
    <div className="card" style={{ borderColor: 'var(--error)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ fontSize: '1.1rem', color: 'var(--error)' }}>Offline Sync Conflicts &amp; Rejected Changes</h3>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            These offline changes conflicted with newer updates in the cloud and were not overwritten silently.
          </p>
        </div>
        <button className="btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>

      {conflicts.map((c) => (
        <div
          key={c.operationId}
          style={{
            padding: 12,
            borderRadius: 8,
            background: 'var(--surface-container)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700 }}>
              {c.entityType.toUpperCase()} {c.operation} ({c.status})
            </div>
            <div style={{ color: 'var(--error)', fontSize: '0.88rem', marginTop: 2 }}>
              {c.errorMessage || 'Conflict detected'}
            </div>
            <pre style={{ fontSize: '0.78rem', margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
              {JSON.stringify(c.payload)}
            </pre>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-secondary" onClick={() => void onDismiss(c.operationId)}>
              Accept Cloud &amp; Dismiss
            </button>
            <button className="btn-primary" onClick={() => void onRetry(c.operationId)}>
              Retry with Latest Server
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

