import { ChangeEvent, useRef, useState } from 'react';
import type { AtelierRecord } from '../types.js';
import { exportAtelierBackup, parseAtelierBackup, todayIsoDate } from '../storage.js';
import { BackupIcon } from './Icons.js';

interface Props {
  records: AtelierRecord[];
  onRestoreBackup: (records: AtelierRecord[]) => Promise<void>;
}

export function BackupDataView({ records, onRestoreBackup }: Props) {
  const [statusError, setStatusError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  function handleExport() {
    const json = exportAtelierBackup(records);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `styles-by-gathoni-backup-${todayIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusError(null);
    try {
      const text = await file.text();
      const parsed = parseAtelierBackup(text);
      const confirmed = window.confirm(
        `Restore ${parsed.length} client record(s) from "${file.name}"? This replaces the current local desktop list.`
      );
      if (!confirmed) return;
      await onRestoreBackup(parsed);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not restore backup file');
    }
  }

  const totalPhotos = records.reduce((sum, r) => sum + r.inspoPhotos.length, 0);
  const totalPayments = records.reduce((sum, r) => sum + r.payments.length, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="m3-card-expressive" style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 24, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="page-eyebrow">Desktop-Only Storage</div>
          <h2 className="section-heading" style={{ fontSize: '1.5rem' }}>
            Local Atelier Vault &amp; Backups
          </h2>
          <p style={{ margin: 0, color: 'var(--md-on-surface-variant)', lineHeight: 1.55 }}>
            All client names, pickup days, deposit dates, payments, upper &amp; lower body measurements, and
            inspo photos are saved directly on this computer in IndexedDB — no internet or server login required.
            Export a backup regularly so you always have a copy.
          </p>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
            <button type="button" className="btn btn-filled" onClick={handleExport}>
              <BackupIcon size={18} /> Export Backup (.json)
            </button>
            <button type="button" className="btn btn-outlined" onClick={() => fileRef.current?.click()}>
              Restore From Backup
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImport(e)}
            />
          </div>

          {statusError && (
            <div className="chip chip-error" style={{ width: 'fit-content' }}>
              {statusError}
            </div>
          )}
        </div>

        {/* Brand Showcase honoring Brand Book: >= 100px width, 40px clear space */}
        <div
          style={{
            background: 'var(--md-surface-container-low)',
            borderRadius: 24,
            padding: 40,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 12,
          }}
        >
          <img
            src="./logo.svg"
            alt="Styles by Gathoni"
            style={{ width: 112, height: 'auto', display: 'block' }}
          />
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 600 }}>
            Styles by Gathoni
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--md-on-surface-variant)', fontStyle: 'italic' }}>
            “True luxury is in the fit.”
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
        <div className="kpi-tile">
          <div className="kpi-label">Saved Client Dossiers</div>
          <div className="kpi-value tabular">{records.length}</div>
          <div className="kpi-note">Stored locally on desktop</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Inspo Photos Stored</div>
          <div className="kpi-value tabular">{totalPhotos}</div>
          <div className="kpi-note">Compressed offline image data</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Payment Entries</div>
          <div className="kpi-value tabular">{totalPayments}</div>
          <div className="kpi-note">Deposits &amp; installment records</div>
        </div>
      </div>
    </div>
  );
}
