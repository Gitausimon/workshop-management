import { FormEvent, useEffect, useState } from 'react';
import { ALL_PERMISSION_KEYS } from '@workshop/shared';
import { api } from '../services/api.js';
import type { AuditLogDto, RoleDto, UserDto } from '../types.js';

interface Props {
  users: UserDto[];
  roles: RoleDto[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function StaffSection({ users, roles, onRefresh, onSuccess, onError }: Props) {
  const [workerName, setWorkerName] = useState('');
  const [workerIdentifier, setWorkerIdentifier] = useState('');
  const [workerPassword, setWorkerPassword] = useState('');
  const [workerRoleId, setWorkerRoleId] = useState('');

  // Custom Role creation
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [rolePerms, setRolePerms] = useState<string[]>([]);

  // Per-user role & override management
  const [managingUser, setManagingUser] = useState<UserDto | null>(null);
  const [overrideKey, setOverrideKey] = useState<string>(ALL_PERMISSION_KEYS[0]);
  const [overrideEffect, setOverrideEffect] = useState<'grant' | 'deny'>('grant');

  // Audit logs
  const [showAudit, setShowAudit] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);

  useEffect(() => {
    if (!workerRoleId && roles.length > 0) {
      const tailor = roles.find((r) => r.name === 'Tailor');
      setWorkerRoleId((tailor || roles[0]).id);
    }
  }, [roles, workerRoleId]);

  async function handleCreateWorker(e: FormEvent) {
    e.preventDefault();
    if (!workerRoleId) {
      onError('Please choose a job role.');
      return;
    }
    try {
      await api.createUser({
        name: workerName.trim(),
        identifier: workerIdentifier.trim(),
        password: workerPassword,
        roleIds: [workerRoleId],
      });
      onSuccess(`Created worker account for "${workerName}".`);
      setWorkerName('');
      setWorkerIdentifier('');
      setWorkerPassword('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create worker account');
    }
  }

  async function handleToggleActive(u: UserDto) {
    try {
      await api.updateUser(u.id, { active: !u.active });
      onSuccess(`${u.name} is now ${!u.active ? 'Active' : 'Turned Off'}.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update account status');
    }
  }

  async function handleChangeRole(userId: string, roleId: string) {
    try {
      await api.updateUser(userId, { roleIds: [roleId] });
      onSuccess('Updated worker role (active sessions refreshed).');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update role');
    }
  }

  async function handleCreateRole(e: FormEvent) {
    e.preventDefault();
    try {
      await api.createRole({
        name: roleName.trim(),
        description: roleDesc.trim() || undefined,
        permissionKeys: rolePerms,
      });
      onSuccess(`Created custom role "${roleName}".`);
      setRoleName('');
      setRoleDesc('');
      setRolePerms([]);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create role');
    }
  }

  async function handleAddOverride(e: FormEvent) {
    e.preventDefault();
    if (!managingUser) return;
    try {
      await api.setPermissionOverride(managingUser.id, {
        permissionKey: overrideKey,
        effect: overrideEffect,
      });
      onSuccess(`Set permission override (${overrideEffect} ${overrideKey}) for ${managingUser.name}.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not set permission override');
    }
  }

  async function handleRemoveOverride(userId: string, permissionKey: string) {
    try {
      await api.removePermissionOverride(userId, permissionKey);
      onSuccess(`Removed override for ${permissionKey}.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove override');
    }
  }

  async function toggleAuditLogs() {
    if (showAudit) {
      setShowAudit(false);
      return;
    }
    try {
      const res = await api.listAuditLogs();
      setAuditLogs(res.logs as AuditLogDto[]);
      setShowAudit(true);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load audit history');
    }
  }

  async function handleDeleteRole(role: RoleDto) {
    if (role.isSystemRole) {
      onError('System roles cannot be deleted.');
      return;
    }
    if (!window.confirm(`Delete custom role "${role.name}"?`)) return;
    try {
      await api.deleteRole(role.id);
      onSuccess(`Deleted custom role "${role.name}".`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete role');
    }
  }

  async function handleUpdateRole(role: RoleDto) {
    const description = window.prompt('Role description', role.description || '')?.trim();
    if (description === undefined) return;
    try {
      await api.updateRole(role.id, { description: description || null });
      onSuccess(`Updated role "${role.name}".`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update role');
    }
  }

  return (
    <>
      <form className="card" onSubmit={handleCreateWorker} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h3 style={{ fontSize: '1.15rem' }}>Add a New Worker Account</h3>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            Create a login for a tailor, delivery rider, or custom role so they can use the app on their phone.
          </p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr 1fr auto', gap: 12, alignItems: 'flex-end' }}>
          <div className="field">
            <label className="field-label">Worker Name</label>
            <input
              className="input"
              placeholder="e.g. Amina"
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Phone or Email (for Login)</label>
            <input
              className="input"
              placeholder="e.g. amina@stylesbygathoni.com"
              value={workerIdentifier}
              onChange={(e) => setWorkerIdentifier(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Password</label>
            <input
              className="input"
              type="password"
              placeholder="At least 6 letters/numbers"
              value={workerPassword}
              onChange={(e) => setWorkerPassword(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Job Role</label>
            <select
              className="input"
              value={workerRoleId}
              onChange={(e) => setWorkerRoleId(e.target.value)}
              required
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
            Create Account
          </button>
        </div>
      </form>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ fontSize: '1.15rem' }}>All Workers</h3>
          <button className="btn-secondary" onClick={() => void toggleAuditLogs()}>
            {showAudit ? 'Hide Activity History' : 'View Activity History'}
          </button>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Login Email / Phone</th>
              <th>Job Role</th>
              <th>Account Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.identifier}</td>
                <td>
                  <select
                    className="input"
                    style={{ width: 'auto', padding: '6px 10px' }}
                    value={u.roles[0]?.id || ''}
                    onChange={(e) => void handleChangeRole(u.id, e.target.value)}
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{u.active ? 'Active' : 'Turned Off'}</td>
                <td>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn-secondary" onClick={() => void handleToggleActive(u)}>
                      {u.active ? 'Turn Off' : 'Activate'}
                    </button>
                    <button className="btn-secondary" onClick={() => setManagingUser(u)}>
                      Permissions
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {managingUser && (
        <div className="card" style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Special Permission Overrides — {managingUser.name}</h3>
            <button className="btn-secondary" onClick={() => setManagingUser(null)}>
              Close
            </button>
          </div>
          <form onSubmit={handleAddOverride} style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: 2 }}>
              <label className="field-label">Permission</label>
              <select className="input" value={overrideKey} onChange={(e) => setOverrideKey(e.target.value)}>
                {ALL_PERMISSION_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">Effect</label>
              <select className="input" value={overrideEffect} onChange={(e) => setOverrideEffect(e.target.value as 'grant' | 'deny')}>
                <option value="grant">Grant</option>
                <option value="deny">Deny</option>
              </select>
            </div>
            <button className="btn-primary" type="submit" style={{ height: 42 }}>
              Apply Override
            </button>
          </form>
          {managingUser.overrides && managingUser.overrides.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {managingUser.overrides.map((ov) => (
                <span
                  key={ov.permissionKey}
                  style={{
                    background: 'var(--surface-container)',
                    padding: '6px 10px',
                    borderRadius: 8,
                    fontSize: '0.85rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <strong>{ov.effect.toUpperCase()}</strong> {ov.permissionKey}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 6px', fontSize: '0.75rem' }}
                    onClick={() => void handleRemoveOverride(managingUser.id, ov.permissionKey)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <form className="card" onSubmit={handleCreateRole} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h3 style={{ fontSize: '1.15rem' }}>Create a Custom Job Role (e.g., Quality Controller, Receptionist)</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 12 }}>
          <div className="field">
            <label className="field-label">Role Name</label>
            <input className="input" placeholder="e.g. Quality Controller" value={roleName} onChange={(e) => setRoleName(e.target.value)} required />
          </div>
          <div className="field">
            <label className="field-label">Description (Optional)</label>
            <input className="input" placeholder="Inspects finished garments" value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          {ALL_PERMISSION_KEYS.map((key) => {
            const checked = rolePerms.includes(key);
            return (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setRolePerms((prev) =>
                      checked ? prev.filter((p) => p !== key) : [...prev, key]
                    )
                  }
                />
                {key}
              </label>
            );
          })}
        </div>
        <div>
          <button className="btn-primary" type="submit">
            Create Custom Role
          </button>
        </div>
      </form>

      <div className="card">
        <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Job Roles</h3>
        <div style={{ display: 'grid', gap: 8 }}>
          {roles.map((role) => (
            <div key={role.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: 'var(--surface-container)', borderRadius: 8 }}>
              <div>
                <strong>{role.name}</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>{role.description || (role.isSystemRole ? 'Built-in system role' : 'Custom role')}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn-secondary" onClick={() => void handleUpdateRole(role)}>Edit</button>
                {!role.isSystemRole && <button className="btn-secondary" onClick={() => void handleDeleteRole(role)}>Delete</button>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {showAudit && (
        <div className="card">
          <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Workshop Activity &amp; Permission Audit Log</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Worker</th>
                <th>Action</th>
                <th>Record</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.createdAt).toLocaleString()}</td>
                  <td>{log.user?.name || 'System'}</td>
                  <td>{log.action}</td>
                  <td>
                    {log.entityType} ({log.entityId.slice(0, 8)}…)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

