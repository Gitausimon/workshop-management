import { useEffect, useMemo, useState } from 'react';
import './styles/expressive.css';
import type { AtelierNavTab, AtelierRecord } from './types.js';
import {
  computePaymentSummary,
  countFilledMeasurements,
  deleteRecord,
  formatKes,
  formatShortDate,
  getPickupUrgency,
  loadAllRecords,
  replaceAllRecords,
  saveRecord,
} from './storage.js';
import {
  BackupIcon,
  CalendarIcon,
  ClientsIcon,
  CloseIcon,
  DashboardIcon,
  PaymentsIcon,
  PhotoIcon,
  PlusIcon,
} from './components/Icons.js';
import { ClientOrderFormModal } from './components/ClientOrderFormModal.js';
import { ClientDossier } from './components/ClientDossier.js';
import { PickupCalendarView } from './components/PickupCalendarView.js';
import { PaymentsLedgerView } from './components/PaymentsLedgerView.js';
import { BackupDataView } from './components/BackupDataView.js';
import {
  restoreCloudSession,
  signInCloud,
  signOutCloud,
  syncRecordsToCloud,
  type CloudUser,
} from './atelierSync.js';

type ClientFilter = 'all' | 'active' | 'ready' | 'deposit_pending' | 'picked_up';

export function AtelierApp() {
  const [records, setRecords] = useState<AtelierRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [nav, setNav] = useState<AtelierNavTab>('overview');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState<ClientFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AtelierRecord | null>(null);

  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);

  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [cloudIdentifier, setCloudIdentifier] = useState('admin@stylesbygathoni.com');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [updateState, setUpdateState] = useState<{ status: 'available' | 'downloaded'; version: string } | null>(null);

  function notify(text: string, isError = false) {
    setToast({ text, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4200);
  }

  async function refreshRecords(preferId?: string) {
    try {
      const loaded = await loadAllRecords();
      setRecords(loaded);
      if (preferId) {
        setSelectedClientId(preferId);
      } else if (!selectedClientId || !loaded.some((r) => r.id === selectedClientId)) {
        setSelectedClientId(loaded[0]?.id || null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load local desktop records', true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshRecords();
    void restoreCloudSession().then((u) => {
      if (u) setCloudUser(u);
    });
    const desktopApi = (window as unknown as {
      workshopDesktop?: {
        onUpdateAvailable?: (cb: (v: string) => void) => void;
        onUpdateDownloaded?: (cb: (v: string) => void) => void;
      };
    }).workshopDesktop;
    desktopApi?.onUpdateAvailable?.((version) => setUpdateState({ status: 'available', version }));
    desktopApi?.onUpdateDownloaded?.((version) => setUpdateState({ status: 'downloaded', version }));
  }, []);

  async function handleCloudSignIn(e: React.FormEvent) {
    e.preventDefault();
    setCloudBusy(true);
    try {
      const user = await signInCloud(cloudIdentifier, cloudPassword);
      setCloudUser(user);
      setCloudPassword('');
      setCloudModalOpen(false);
      notify(`Connected to Render as ${user.name}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cloud sign-in failed', true);
    } finally {
      setCloudBusy(false);
    }
  }

  function handleCloudSignOut() {
    signOutCloud();
    setCloudUser(null);
    notify('Signed out of Render cloud');
  }

  async function handleSyncNow() {
    if (!cloudUser) {
      setCloudModalOpen(true);
      return;
    }
    setSyncing(true);
    try {
      const res = await syncRecordsToCloud(records);
      notify(
        res.synced > 0
          ? `Synced ${res.synced} client order(s) to Render`
          : 'All client orders are already synced to Render'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync to Render failed', true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveFromModal(record: AtelierRecord) {
    const saved = await saveRecord(record);
    await refreshRecords(saved.id);
    setModalOpen(false);
    setEditingRecord(null);
    setNav('clients');
    notify(`Saved dossier for ${saved.clientName}.`);
  }

  async function handleUpdateRecord(updated: AtelierRecord, message?: string) {
    const saved = await saveRecord(updated);
    await refreshRecords(saved.id);
    if (message) notify(message);
  }

  async function handleDeleteRecord(record: AtelierRecord) {
    const confirmed = window.confirm(
      `Delete "${record.clientName} — ${record.clothType}"? This removes her measurements, payments, and inspo photos from this computer.`
    );
    if (!confirmed) return;
    await deleteRecord(record.id);
    await refreshRecords();
    notify(`Deleted dossier for ${record.clientName}.`);
  }

  async function handleRestoreBackup(restored: AtelierRecord[]) {
    await replaceAllRecords(restored);
    await refreshRecords(restored[0]?.id);
    notify(`Restored ${restored.length} client record(s).`);
  }

  function openNewModal() {
    setEditingRecord(null);
    setModalOpen(true);
  }

  function openClientDossier(id: string) {
    setSelectedClientId(id);
    setNav('clients');
  }

  const metrics = useMemo(() => {
    let activeCount = 0;
    let urgentPickupCount = 0;
    let depositPendingCount = 0;
    let totalCollected = 0;
    let totalBalance = 0;

    for (const r of records) {
      const urg = getPickupUrgency(r);
      const pay = computePaymentSummary(r);
      if (r.pickupStatus !== 'PICKED_UP') {
        activeCount += 1;
        if (urg.state === 'OVERDUE' || urg.state === 'TODAY' || urg.state === 'SOON') {
          urgentPickupCount += 1;
        }
      }
      if (!pay.depositPaid) depositPendingCount += 1;
      totalCollected += pay.totalPaid;
      totalBalance += pay.balance;
    }

    return {
      activeCount,
      urgentPickupCount,
      depositPendingCount,
      totalCollected,
      totalBalance,
    };
  }, [records]);

  const upcomingPickups = useMemo(() => {
    return [...records]
      .filter((r) => r.pickupStatus !== 'PICKED_UP')
      .sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));
  }, [records]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (q) {
        const matched =
          r.clientName.toLowerCase().includes(q) ||
          r.clientPhone.toLowerCase().includes(q) ||
          r.clothType.toLowerCase().includes(q) ||
          r.materialType.toLowerCase().includes(q);
        if (!matched) return false;
      }
      if (clientFilter === 'active') return r.pickupStatus === 'IN_PROGRESS';
      if (clientFilter === 'ready') return r.pickupStatus === 'READY_FOR_PICKUP';
      if (clientFilter === 'picked_up') return r.pickupStatus === 'PICKED_UP';
      if (clientFilter === 'deposit_pending') return !computePaymentSummary(r).depositPaid;
      return true;
    });
  }, [records, search, clientFilter]);

  const selectedRecord = useMemo(() => {
    return records.find((r) => r.id === selectedClientId) || filteredClients[0] || null;
  }, [records, selectedClientId, filteredClients]);

  const headerMeta: Record<AtelierNavTab, { eyebrow: string; title: string; subtitle: string }> = {
    overview: {
      eyebrow: 'Styles by Gathoni · Atelier Workspace',
      title: 'Bespoke Fitting & Pickup Desk',
      subtitle: 'Track client pickup days, deposits, payments, upper & lower body measurements, fabrics, and inspo photos.',
    },
    clients: {
      eyebrow: 'Client Dossiers',
      title: 'Clients, Measurements & Cloth Specs',
      subtitle: 'Select a client to inspect her inspo photo, upper/lower measurements, pickup day, and payments.',
    },
    calendar: {
      eyebrow: 'Collection Schedule',
      title: 'Pickup Days Calendar',
      subtitle: 'See exactly which days clients are picking up their clothes.',
    },
    payments: {
      eyebrow: 'Atelier Ledger',
      title: 'Deposits & Payment Tracking',
      subtitle: 'Monitor when deposits were paid, installments, and balances remaining.',
    },
    backup: {
      eyebrow: 'Desktop Vault',
      title: 'Offline Storage & Backups',
      subtitle: 'Everything is stored locally on this desktop. Export or restore a backup anytime.',
    },
  };

  const currentHeader = headerMeta[nav];

  async function handleCheckForUpdates() {
    const desktopApi = (window as unknown as {
      workshopDesktop?: {
        checkForUpdates?: () => Promise<{ status: string; version?: string | null; message?: string }>;
      };
    }).workshopDesktop;
    if (!desktopApi?.checkForUpdates) {
      notify('Update check is only available in the installed desktop app');
      return;
    }
    notify('Checking for updates…');
    const res = await desktopApi.checkForUpdates();
    if (res.status === 'dev') {
      notify('Running in dev mode — updates apply to packaged releases');
    } else if (res.status === 'error') {
      notify(res.message || 'Could not check for updates', true);
    } else if (!updateState) {
      notify('You are on the latest version');
    }
  }

  return (
    <div className="atelier-shell">
      {/* Material 3 Expressive Navigation Rail */}
      <aside className="atelier-rail">
        <div className="rail-brand" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="./logo.svg"
            alt="Styles by Gathoni"
            style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'contain', flexShrink: 0 }}
          />
          <div>
            <div className="rail-brand-title">Styles by Gathoni</div>
            <div className="rail-brand-tagline">True luxury is in the fit.</div>
          </div>
        </div>

        <button type="button" className="rail-fab" onClick={openNewModal}>
          <PlusIcon size={18} />
          <span>New Client Order</span>
        </button>

        <nav className="rail-nav" aria-label="Primary Navigation">
          <button
            type="button"
            className={`rail-nav-btn ${nav === 'overview' ? 'active' : ''}`}
            onClick={() => setNav('overview')}
          >
            <DashboardIcon size={18} />
            <span>Overview</span>
          </button>

          <button
            type="button"
            className={`rail-nav-btn ${nav === 'clients' ? 'active' : ''}`}
            onClick={() => setNav('clients')}
          >
            <ClientsIcon size={18} />
            <span>Clients &amp; Fittings</span>
            {records.length > 0 && <span className="rail-nav-badge">{records.length}</span>}
          </button>

          <button
            type="button"
            className={`rail-nav-btn ${nav === 'calendar' ? 'active' : ''}`}
            onClick={() => setNav('calendar')}
          >
            <CalendarIcon size={18} />
            <span>Pickup Calendar</span>
            {metrics.urgentPickupCount > 0 && (
              <span className="rail-nav-badge">{metrics.urgentPickupCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`rail-nav-btn ${nav === 'payments' ? 'active' : ''}`}
            onClick={() => setNav('payments')}
          >
            <PaymentsIcon size={18} />
            <span>Payments</span>
            {metrics.depositPendingCount > 0 && (
              <span className="rail-nav-badge">{metrics.depositPendingCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`rail-nav-btn ${nav === 'backup' ? 'active' : ''}`}
            onClick={() => setNav('backup')}
          >
            <BackupIcon size={18} />
            <span>Backup &amp; Data</span>
          </button>
        </nav>

        <div className="rail-footer">
          {cloudUser ? (
            <>
              <div style={{ fontWeight: 700, color: 'rgba(248, 249, 250, 0.92)' }}>
                Cloud: {cloudUser.name}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button
                  type="button"
                  className="btn-tonal"
                  style={{ flex: 1, padding: '6px 8px', fontSize: 12 }}
                  onClick={() => void handleSyncNow()}
                  disabled={syncing}
                >
                  {syncing ? 'Syncing…' : 'Sync Now'}
                </button>
                <button
                  type="button"
                  className="btn-outlined"
                  style={{ padding: '6px 8px', fontSize: 12, color: '#fff', borderColor: 'rgba(255,255,255,0.25)' }}
                  onClick={handleCloudSignOut}
                >
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 700, color: 'rgba(248, 249, 250, 0.85)' }}>Local Mode</div>
              <div>Saved locally · Offline ready</div>
              <button
                type="button"
                className="btn-tonal"
                style={{ width: '100%', marginTop: 8, padding: '6px 10px', fontSize: 12 }}
                onClick={() => setCloudModalOpen(true)}
              >
                Connect to Render Cloud
              </button>
            </>
          )}
          <button
            type="button"
            style={{
              width: '100%',
              marginTop: 8,
              padding: '8px 12px',
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: '0.01em',
              color: '#F8F9FA',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              borderRadius: 999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              cursor: 'pointer',
              transition: 'background 150ms ease, border-color 150ms ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255, 133, 51, 0.18)';
              e.currentTarget.style.borderColor = 'rgba(255, 133, 51, 0.55)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.16)';
            }}
            onClick={() => void handleCheckForUpdates()}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>Check for Updates</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="atelier-main">
        {updateState && (
          <div
            className="no-print"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 16px',
              marginBottom: 14,
              borderRadius: 12,
              background: '#FFE4D1',
              color: '#3D1800',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span>
              {updateState.status === 'downloaded'
                ? `Update v${updateState.version} is ready to install.`
                : `Downloading update v${updateState.version}…`}
            </span>
            {updateState.status === 'downloaded' && (
              <button
                type="button"
                className="btn-primary"
                style={{ padding: '6px 12px', fontSize: 12 }}
                onClick={() => {
                  const desktopApi = (window as unknown as {
                    workshopDesktop?: { installUpdate?: () => void };
                  }).workshopDesktop;
                  desktopApi?.installUpdate?.();
                }}
              >
                Restart &amp; Update
              </button>
            )}
          </div>
        )}
        <header className="page-header no-print">
          <div>
            <div className="page-eyebrow">{currentHeader.eyebrow}</div>
            <h1 className="page-title">{currentHeader.title}</h1>
            <p className="page-subtitle">{currentHeader.subtitle}</p>
          </div>
          {nav !== 'overview' && (
            <button type="button" className="btn btn-filled" onClick={openNewModal}>
              <PlusIcon size={17} /> Add Client
            </button>
          )}
        </header>

        {loading ? (
          <div className="m3-card">Loading local atelier records...</div>
        ) : nav === 'overview' ? (
          <>
            <section className="overview-hero">
              <div className="hero-banner">
                <div>
                  <div
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.12em',
                      color: 'var(--md-primary)',
                      marginBottom: 8,
                    }}
                  >
                    Bespoke Craftsmanship · Precision · Exclusivity
                  </div>
                  <h2 className="hero-banner-title">
                    Every silhouette, measurement, fabric, and pickup day in one calm desk.
                  </h2>
                  <p className="hero-banner-sub">
                    Add a client name, schedule the day she picks up her clothes, record her upper &amp;
                    lower body measurements, pin her inspo photo, and track her deposit date and payments.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-filled" onClick={openNewModal}>
                    <PlusIcon size={17} /> Add Client &amp; Measurements
                  </button>
                  {records.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outlined"
                      style={{ background: 'rgba(255,255,255,0.08)', color: '#fff', borderColor: 'rgba(255,255,255,0.25)' }}
                      onClick={() => setNav('clients')}
                    >
                      Browse All Clients ({records.length})
                    </button>
                  )}
                </div>
              </div>

              <div className="hero-stats-grid">
                <div className="kpi-tile">
                  <div className="kpi-label">Active Pieces</div>
                  <div className="kpi-value tabular">{metrics.activeCount}</div>
                  <div className="kpi-note">Not yet picked up</div>
                </div>
                <div className="kpi-tile highlight">
                  <div className="kpi-label">Due Soon / Overdue</div>
                  <div className="kpi-value tabular">{metrics.urgentPickupCount}</div>
                  <div className="kpi-note">Pickups within 3 days</div>
                </div>
                <div className="kpi-tile">
                  <div className="kpi-label">Deposits Pending</div>
                  <div className="kpi-value tabular">{metrics.depositPendingCount}</div>
                  <div className="kpi-note">Awaiting deposit date</div>
                </div>
                <div className="kpi-tile">
                  <div className="kpi-label">Collected Total</div>
                  <div className="kpi-value tabular" style={{ fontSize: '1.35rem', color: 'var(--md-success)' }}>
                    {formatKes(metrics.totalCollected)}
                  </div>
                  <div className="kpi-note">Balance due: {formatKes(metrics.totalBalance)}</div>
                </div>
              </div>
            </section>

            {records.length === 0 ? (
              <section className="empty-state">
                <div style={{ padding: 20 }}>
                  <img
                    src="./logo.svg"
                    alt="Styles by Gathoni"
                    style={{ width: 108, height: 'auto', display: 'block' }}
                  />
                </div>
                <h2 className="section-heading" style={{ fontSize: '1.5rem' }}>
                  Ready for your first bespoke client
                </h2>
                <p style={{ maxWidth: 480, color: 'var(--md-on-surface-variant)', margin: 0, lineHeight: 1.55 }}>
                  Create a client dossier to record her pickup day, deposit date, payments, upper &amp;
                  lower body measurements, cloth type, material, and inspiration photo.
                </p>
                <button type="button" className="btn btn-filled" onClick={openNewModal} style={{ marginTop: 6 }}>
                  <PlusIcon size={17} /> Add First Client
                </button>
              </section>
            ) : (
              <section className="overview-columns">
                {/* Upcoming Pickups */}
                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 14,
                    }}
                  >
                    <div>
                      <h3 className="section-heading">Upcoming Pickup Days</h3>
                      <div className="field-hint">Sorted by earliest pickup date</div>
                    </div>
                    <button type="button" className="btn btn-text" onClick={() => setNav('calendar')}>
                      Open Calendar
                    </button>
                  </div>

                  {upcomingPickups.length === 0 ? (
                    <div className="field-hint">All current orders have been picked up.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {upcomingPickups.slice(0, 7).map((r) => {
                        const urg = getPickupUrgency(r);
                        const pay = computePaymentSummary(r);
                        const badgeClass =
                          urg.state === 'OVERDUE'
                            ? 'chip-error'
                            : urg.state === 'TODAY' || urg.state === 'SOON'
                              ? 'chip-warning'
                              : 'chip-neutral';
                        async function handleCheckForUpdates() {
    const desktopApi = (window as unknown as {
      workshopDesktop?: {
        checkForUpdates?: () => Promise<{ status: string; version?: string | null; message?: string }>;
      };
    }).workshopDesktop;
    if (!desktopApi?.checkForUpdates) {
      notify('Update check is only available in the installed desktop app');
      return;
    }
    notify('Checking for updates…');
    const res = await desktopApi.checkForUpdates();
    if (res.status === 'dev') {
      notify('Running in dev mode — updates apply to packaged releases');
    } else if (res.status === 'error') {
      notify(res.message || 'Could not check for updates', true);
    } else if (!updateState) {
      notify('You are on the latest version');
    }
  }

  return (
                          <button
                            type="button"
                            key={r.id}
                            className="client-row-card"
                            style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}
                            onClick={() => openClientDossier(r.id)}
                          >
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{r.clientName}</div>
                              <div className="field-hint">
                                {r.clothType} · {r.materialType}
                              </div>
                              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                                <span className={`chip ${badgeClass}`}>{urg.label}</span>
                                <span className={`chip ${pay.depositPaid ? 'chip-success' : 'chip-warning'}`}>
                                  {pay.depositPaid
                                    ? `Deposit ${formatShortDate(pay.depositPaidAt)}`
                                    : 'Deposit Pending'}
                                </span>
                              </div>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <div className="tabular" style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                                {formatShortDate(r.pickupDate)}
                              </div>
                              <div className="field-hint tabular">Bal: {formatKes(pay.balance)}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Recent Client Dossiers */}
                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 14,
                    }}
                  >
                    <div>
                      <h3 className="section-heading">Client Dossiers</h3>
                      <div className="field-hint">Inspo photo, cloth &amp; measurements</div>
                    </div>
                    <button type="button" className="btn btn-text" onClick={() => setNav('clients')}>
                      View All
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {records.slice(0, 6).map((r) => {
                      const counts = countFilledMeasurements(r);
                      const pay = computePaymentSummary(r);
                      async function handleCheckForUpdates() {
    const desktopApi = (window as unknown as {
      workshopDesktop?: {
        checkForUpdates?: () => Promise<{ status: string; version?: string | null; message?: string }>;
      };
    }).workshopDesktop;
    if (!desktopApi?.checkForUpdates) {
      notify('Update check is only available in the installed desktop app');
      return;
    }
    notify('Checking for updates…');
    const res = await desktopApi.checkForUpdates();
    if (res.status === 'dev') {
      notify('Running in dev mode — updates apply to packaged releases');
    } else if (res.status === 'error') {
      notify(res.message || 'Could not check for updates', true);
    } else if (!updateState) {
      notify('You are on the latest version');
    }
  }

  return (
                        <button
                          type="button"
                          key={r.id}
                          className="client-row-card"
                          onClick={() => openClientDossier(r.id)}
                        >
                          <div className="client-thumb">
                            {r.inspoPhotos[0] ? (
                              <img src={r.inspoPhotos[0].dataUrl} alt={r.clientName} />
                            ) : (
                              <PhotoIcon size={20} />
                            )}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ fontWeight: 700, fontSize: '0.96rem' }}>{r.clientName}</span>
                              <span className="tabular" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                                {formatKes(pay.totalPaid)} / {formatKes(pay.totalAmount)}
                              </span>
                            </div>
                            <div className="field-hint" style={{ marginTop: 2 }}>
                              {r.clothType} · {r.materialType}
                            </div>
                            <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                              <span className="chip chip-neutral">
                                Upper: {counts.upperCount} · Lower: {counts.lowerCount}
                              </span>
                              <span className="chip chip-accent tabular">
                                Pickup: {formatShortDate(r.pickupDate)}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}
          </>
        ) : nav === 'clients' ? (
          records.length === 0 ? (
            <section className="empty-state">
              <div style={{ padding: 20 }}>
                <img src="./logo.svg" alt="Styles by Gathoni" style={{ width: 104, height: 'auto' }} />
              </div>
              <h2 className="section-heading">No clients saved yet</h2>
              <p className="field-hint" style={{ maxWidth: 420 }}>
                Click "Add Client" to create your first bespoke dossier with measurements, inspo photo, pickup day,
                and deposit tracking.
              </p>
              <button type="button" className="btn btn-filled" onClick={openNewModal}>
                <PlusIcon size={17} /> Add First Client
              </button>
            </section>
          ) : (
            <div className="clients-split">
              <aside className="client-list-panel no-print">
                <input
                  className="m3-input"
                  placeholder="Search client, cloth, or material..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />

                <div className="filter-pills">
                  {(
                    [
                      ['all', 'All'],
                      ['active', 'In Progress'],
                      ['ready', 'Ready'],
                      ['deposit_pending', 'No Deposit'],
                      ['picked_up', 'Picked Up'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      type="button"
                      key={key}
                      className={`filter-pill ${clientFilter === key ? 'active' : ''}`}
                      onClick={() => setClientFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="client-list-scroll">
                  {filteredClients.length === 0 ? (
                    <div className="field-hint" style={{ padding: 12 }}>
                      No clients match this filter.
                    </div>
                  ) : (
                    filteredClients.map((r) => {
                      const urg = getPickupUrgency(r);
                      const pay = computePaymentSummary(r);
                      const isSelected = selectedRecord?.id === r.id;
                      async function handleCheckForUpdates() {
    const desktopApi = (window as unknown as {
      workshopDesktop?: {
        checkForUpdates?: () => Promise<{ status: string; version?: string | null; message?: string }>;
      };
    }).workshopDesktop;
    if (!desktopApi?.checkForUpdates) {
      notify('Update check is only available in the installed desktop app');
      return;
    }
    notify('Checking for updates…');
    const res = await desktopApi.checkForUpdates();
    if (res.status === 'dev') {
      notify('Running in dev mode — updates apply to packaged releases');
    } else if (res.status === 'error') {
      notify(res.message || 'Could not check for updates', true);
    } else if (!updateState) {
      notify('You are on the latest version');
    }
  }

  return (
                        <button
                          type="button"
                          key={r.id}
                          className={`client-row-card ${isSelected ? 'selected' : ''}`}
                          onClick={() => setSelectedClientId(r.id)}
                        >
                          <div className="client-thumb">
                            {r.inspoPhotos[0] ? (
                              <img src={r.inspoPhotos[0].dataUrl} alt={r.clientName} />
                            ) : (
                              <PhotoIcon size={20} />
                            )}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{r.clientName}</div>
                            <div className="field-hint" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {r.clothType} · {r.materialType}
                            </div>
                            <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                              <span
                                className={`chip ${
                                  urg.state === 'PICKED_UP'
                                    ? 'chip-success'
                                    : urg.state === 'OVERDUE'
                                      ? 'chip-error'
                                      : urg.state === 'TODAY' || urg.state === 'SOON'
                                        ? 'chip-warning'
                                        : 'chip-neutral'
                                }`}
                                style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                              >
                                {formatShortDate(r.pickupDate)}
                              </span>
                              {!pay.depositPaid && (
                                <span
                                  className="chip chip-warning"
                                  style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                                >
                                  Deposit pending
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              <section>
                {selectedRecord ? (
                  <ClientDossier
                    record={selectedRecord}
                    onUpdate={handleUpdateRecord}
                    onEdit={() => {
                      setEditingRecord(selectedRecord);
                      setModalOpen(true);
                    }}
                    onDelete={() => handleDeleteRecord(selectedRecord)}
                    onOpenLightbox={(src, caption) => setLightbox({ src, caption })}
                  />
                ) : (
                  <div className="m3-card">Select a client on the left to view her dossier.</div>
                )}
              </section>
            </div>
          )
        ) : nav === 'calendar' ? (
          <PickupCalendarView records={records} onSelectClient={openClientDossier} />
        ) : nav === 'payments' ? (
          <PaymentsLedgerView
            records={records}
            onUpdateRecord={handleUpdateRecord}
            onSelectClient={openClientDossier}
          />
        ) : (
          <BackupDataView records={records} onRestoreBackup={handleRestoreBackup} />
        )}
      </main>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <ClientOrderFormModal
          initialRecord={editingRecord}
          existingRecords={records}
          onSave={handleSaveFromModal}
          onClose={() => {
            setModalOpen(false);
            setEditingRecord(null);
          }}
        />
      )}

      {/* Inspo Photo Lightbox */}
      {lightbox && (
        <div
          className="lightbox-overlay"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}
          >
            <img src={lightbox.src} alt={lightbox.caption} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, color: '#fff' }}>
              <span style={{ fontWeight: 600 }}>{lightbox.caption}</span>
              <button
                type="button"
                className="btn btn-outlined"
                style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.4)', background: 'transparent' }}
                onClick={() => setLightbox(null)}
              >
                <CloseIcon size={16} /> Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Sign-In Modal */}
      {cloudModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setCloudModalOpen(false)}
        >
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="modal-title">Connect to Render Cloud</h2>
                <p className="modal-subtitle">Sign in to sync client orders to your Render backend.</p>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setCloudModalOpen(false)}
                aria-label="Close"
              >
                <CloseIcon size={18} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCloudSignIn(e)} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Email or Phone</span>
                <input
                  className="field-input"
                  value={cloudIdentifier}
                  onChange={(e) => setCloudIdentifier(e.target.value)}
                  required
                />
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Password</span>
                <input
                  className="field-input"
                  type="password"
                  value={cloudPassword}
                  onChange={(e) => setCloudPassword(e.target.value)}
                  required
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn-outlined"
                  onClick={() => setCloudModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={cloudBusy}>
                  {cloudBusy ? 'Signing in…' : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Snackbar Feedback */}
      {toast && (
        <div className={`snackbar ${toast.isError ? 'error' : ''}`} role="status">
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ color: '#fff', opacity: 0.8 }}
            aria-label="Dismiss notification"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
