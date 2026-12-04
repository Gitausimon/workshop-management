import { FormEvent, useState } from 'react';
import { api, setStoredToken, setStoredRefreshToken } from '../services/api.js';

export interface SessionUser {
  id: string;
  name: string;
  identifier: string;
  roles: string[];
  permissions: string[];
}

export function LoginPage({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(identifier.trim(), password);
      setStoredToken(res.token);
      setStoredRefreshToken(res.refreshToken);
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell" style={{ justifyContent: 'center', padding: 20 }}>
      <div className="surface-card" style={{ padding: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 20 }}>
          <img
            src="/logo.svg"
            alt="Styles by Gathoni"
            style={{ width: 100, height: 'auto', marginBottom: 12 }}
          />
          <h1 style={{ fontSize: '1.65rem', textAlign: 'center' }}>Styles by Gathoni</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--on-surface-variant)', fontSize: '0.9rem' }}>
            True luxury is in the fit.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 6 }}>
              Email or Phone
            </label>
            <input
              className="input-field"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="staff@stylesbygathoni.com"
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 6 }}>
              Password
            </label>
            <input
              className="input-field"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>

          {error && (
            <div style={{ color: 'var(--error)', fontSize: '0.88rem', fontWeight: 600 }}>
              {error}
            </div>
          )}

          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}

