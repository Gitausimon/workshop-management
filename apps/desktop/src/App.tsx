import { FormEvent, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getStoredToken, setStoredToken, getStoredRefreshToken, setStoredRefreshToken, SOCKET_BASE_URL, type OutboxOp } from './services/api.js';
import {
  type CalendarEventDto,
  type CustomerDto,
  type DeliveryDto,
  type NotificationDto,
  type OrderDto,
  type PaymentSummaryDto,
  type RoleDto,
  type Tab,
  type UserDto,
  friendlyStatus,
} from './types.js';
import { NotificationsPanel } from './components/NotificationsPanel.js';
import { SyncConflictModal } from './components/SyncConflictModal.js';
import { OrdersSection } from './components/OrdersSection.js';
import { DeliveriesSection } from './components/DeliveriesSection.js';
import { CustomersSection } from './components/CustomersSection.js';
import { StaffSection } from './components/StaffSection.js';

const TAB_TITLES: Record<Tab, string> = {
  orders: 'Clothes, Orders & Tailor Tasks',
  deliveries: 'Deliveries & Rider Dispatch',
  payments: 'Payments & Money Tracking',
  calendar: 'Due Dates Calendar',
  customers: 'Customers & Measurements',
  staff: 'Workers, Roles & Access',
  reports: 'Workshop Summary & Reports',
};

export function App() {
  const [user, setUser] = useState<{ id: string; name: string; roles: string[] } | null>(null);
  const [tab, setTab] = useState<Tab>('orders');
  const [identifier, setIdentifier] = useState('admin@stylesbygathoni.com');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryDto[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  const [reportSummary, setReportSummary] = useState<{
    totalOrders: number;
    activeOrders: number;
    overdueOrders: number;
    completedGarments: number;
    totalOrderValue: number;
    totalCollected: number;
    outstandingBalance: number;
    workerCompletions: Array<{ workerId: string; workerName: string; completedTasks: number }>;
  } | null>(null);

  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [conflicts, setConflicts] = useState<OutboxOp[]>([]);
  const [showConflicts, setShowConflicts] = useState(false);

  // Payments tab state
  const [paymentOrderId, setPaymentOrderId] = useState('');
  const [paymentSummary, setPaymentSummary] = useState<PaymentSummaryDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'MPESA' | 'CASH' | 'BANK_TRANSFER' | 'ADJUSTMENT'>('MPESA');
  const [payRef, setPayRef] = useState('');

  // Calendar month filter
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().toISOString().slice(0, 7));

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      void handleSyncNow();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(async () => {
        const refreshToken = getStoredRefreshToken();
        if (!refreshToken) {
          setStoredToken(null);
          return;
        }
        try {
          const refreshed = await api.refresh(refreshToken);
          setStoredToken(refreshed.token);
          setStoredRefreshToken(refreshed.refreshToken);
          setUser(refreshed.user);
        } catch {
          setStoredToken(null);
          setStoredRefreshToken(null);
        }
      });
  }, []);

  function showSuccess(msg: string) {
    setError(null);
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4500);
  }

  function showError(msg: string) {
    setError(msg);
  }

  async function loadPaymentsForOrder(orderId: string) {
    if (!orderId) {
      setPaymentSummary(null);
      return;
    }
    try {
      const res = await api.getOrderPayments(orderId);
      setPaymentSummary(res);
    } catch {
      setPaymentSummary(null);
    }
  }

  async function refreshAll() {
    if (!user) return;
    try {
      const [year, month] = calendarMonth.split('-').map(Number);
      const from = new Date(year, month - 1, 1).toISOString();
      const to = new Date(year, month, 0, 23, 59, 59).toISOString();

      const [oRes, cRes, uRes, rRes, calRes, delRes, repRes, notifRes] = await Promise.all([
        api.listOrders(),
        api.listCustomers(),
        api.listUsers(),
        api.listRoles(),
        api.getCalendar(from, to),
        api.listAllDeliveries(),
        api.getReportsSummary(),
        api.listNotifications(),
      ]);

      const loadedOrders = oRes.orders as OrderDto[];
      const loadedCustomers = cRes.customers as CustomerDto[];
      setOrders(loadedOrders);
      setCustomers(loadedCustomers);
      setUsers(uRes.users as UserDto[]);
      setRoles(rRes.roles as RoleDto[]);
      setCalendarEvents(calRes.events as CalendarEventDto[]);
      setDeliveries(delRes.deliveries as DeliveryDto[]);
      setReportSummary(repRes.summary);
      setNotifications(notifRes.notifications as NotificationDto[]);
      setUnreadCount(notifRes.unreadCount);
      setIsOffline(false);

      if (!paymentOrderId && loadedOrders.length > 0) {
        setPaymentOrderId(loadedOrders[0].id);
        await loadPaymentsForOrder(loadedOrders[0].id);
      } else if (paymentOrderId) {
        await loadPaymentsForOrder(paymentOrderId);
      }
    } catch {
      setIsOffline(true);
      if (window.workshopDesktop) {
        const [localCust, localOrders] = await Promise.all([
          window.workshopDesktop.listLocalCustomers(),
          window.workshopDesktop.listLocalOrders(),
        ]);
        setCustomers(localCust);
        if (Array.isArray(localOrders) && localOrders.length > 0) {
          const custMap = new Map(localCust.map((c) => [c.id, c]));
          setOrders(
            (localOrders as Array<OrderDto & { customerId: string }>).map((o) => ({
              ...o,
              customer: custMap.get(o.customerId) || { id: o.customerId, name: 'Offline Customer', phone: '' },
            }))
          );
        }
      }
    }

    if (window.workshopDesktop) {
      const [pending, conflictOps] = await Promise.all([
        window.workshopDesktop.listPendingOutbox(),
        window.workshopDesktop.listConflictOutbox(),
      ]);
      setPendingSyncCount(pending.length);
      setConflicts(conflictOps);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, [user, calendarMonth]);

  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    const socket = io(SOCKET_BASE_URL, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    const refresh = () => void refreshAll();
    socket.on('order:created', refresh);
    socket.on('order:updated', refresh);
    socket.on('task:created', refresh);
    socket.on('task:updated', refresh);
    socket.on('quality:checked', refresh);
    socket.on('delivery:assigned', refresh);
    socket.on('delivery:completed', refresh);
    socket.on('delivery:failed', refresh);
    socket.on('garment:collected', refresh);
    socket.on('payment:recorded', refresh);
    socket.on('notification:new', refresh);
    return () => {
      socket.disconnect();
    };
  }, [user]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.login(identifier.trim(), password);
      setStoredToken(res.token);
      setStoredRefreshToken(res.refreshToken);
      setUser(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!paymentOrderId) {
      setError('Please choose an order first.');
      return;
    }
    const amountNum = Number(payAmount);
    if (!amountNum || amountNum === 0) {
      setError('Please enter a valid payment amount.');
      return;
    }
    const payload = {
      amount: amountNum,
      method: payMethod,
      reference: payRef.trim() || undefined,
    };
    try {
      await api.recordPayment(paymentOrderId, payload);
      showSuccess(`Recorded payment of KES ${amountNum.toLocaleString()}.`);
      setPayAmount('');
      setPayRef('');
      await loadPaymentsForOrder(paymentOrderId);
    } catch (err) {
      if (window.workshopDesktop && err instanceof TypeError) {
        await window.workshopDesktop.recordPaymentOffline({
          orderId: paymentOrderId,
          ...payload,
        });
        showSuccess(`Recorded payment of KES ${amountNum.toLocaleString()} offline.`);
        setPayAmount('');
        setPayRef('');
        await refreshAll();
      } else {
        setError(err instanceof Error ? err.message : 'Could not record payment');
      }
    }
  }

  async function handleSyncNow() {
    if (!window.workshopDesktop) return;
    setError(null);
    try {
      const pending = await window.workshopDesktop.listPendingOutbox();
      if (pending.length > 0) {
        const deviceId = await window.workshopDesktop.getDeviceId();
        const res = await api.pushSync({
          deviceId,
          operations: pending.map((op) => ({
            operationId: op.operationId,
            deviceId,
            entityType: op.entityType,
            entityId: op.entityId,
            operation: op.operation,
            payload: op.payload,
            ...(op.expectedVersion ? { expectedVersion: op.expectedVersion } : {}),
            createdAt: op.createdAt,
          })),
        });
        const results = res.results as Array<{
          operationId: string;
          status: 'ACCEPTED' | 'DUPLICATE' | 'CONFLICT' | 'REJECTED';
          errorMessage?: string;
        }>;

        const acceptedIds = results
          .filter((r) => r.status === 'ACCEPTED' || r.status === 'DUPLICATE')
          .map((r) => r.operationId);
        if (acceptedIds.length) {
          await window.workshopDesktop.markOperationsSynced(acceptedIds);
        }

        const failedItems = results
          .filter((r): r is { operationId: string; status: 'CONFLICT' | 'REJECTED'; errorMessage?: string } =>
            r.status === 'CONFLICT' || r.status === 'REJECTED'
          )
          .map((r) => ({
            operationId: r.operationId,
            status: r.status,
            errorMessage: r.errorMessage,
          }));
        if (failedItems.length) {
          await window.workshopDesktop.markOperationsFailed(failedItems);
          setShowConflicts(true);
        }
      }

      // Pull remote changes made by mobile employees while offline
      const since = await window.workshopDesktop.getLastSyncedAt();
      const pulled = await api.pullSync(since || undefined);
      await window.workshopDesktop.applyRemoteChanges(pulled);

      showSuccess('Synchronized offline and cloud changes.');
      await refreshAll();
    } catch (err) {
      if (window.workshopDesktop) {
        const pending = await window.workshopDesktop.listPendingOutbox();
        await window.workshopDesktop.markOperationsAttempted(
          pending.map((op) => op.operationId),
          err instanceof Error ? err.message : 'Network sync failed'
        );
      }
      setError(err instanceof Error ? err.message : 'Sync failed. Check connection.');
    }
  }

  if (!user) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card" style={{ width: 420 }}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <img src="./logo.svg" alt="Styles by Gathoni" style={{ width: 100, marginBottom: 10 }} />
            <h1 style={{ fontSize: '1.75rem' }}>Styles by Gathoni</h1>
            <p style={{ color: 'var(--on-surface-variant)', margin: '4px 0 0' }}>
              Workshop Manager Sign In
            </p>
          </div>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label className="field-label">Your Email or Phone</label>
              <input
                className="input"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin@stylesbygathoni.com"
                required
              />
            </div>
            <div className="field">
              <label className="field-label">Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
            </div>
            {error && <div style={{ color: 'var(--error)', fontSize: '0.9rem' }}>{error}</div>}
            <button className="btn-primary" type="submit">
              Sign In
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="desktop-layout">
      <aside className="sidebar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="./logo.svg" alt="" style={{ width: 34, height: 34, borderRadius: '50%' }} />
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600 }}>Styles by Gathoni</div>
            <div style={{ fontSize: '0.75rem', opacity: 0.75 }}>{user.name}</div>
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
          <button className={`nav-item ${tab === 'orders' ? 'active' : ''}`} onClick={() => setTab('orders')}>
            Clothes &amp; Orders
          </button>
          <button className={`nav-item ${tab === 'deliveries' ? 'active' : ''}`} onClick={() => setTab('deliveries')}>
            Deliveries
          </button>
          <button className={`nav-item ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>
            Payments &amp; Money
          </button>
          <button className={`nav-item ${tab === 'calendar' ? 'active' : ''}`} onClick={() => setTab('calendar')}>
            Due Dates Calendar
          </button>
          <button className={`nav-item ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>
            Customers
          </button>
          <button className={`nav-item ${tab === 'staff' ? 'active' : ''}`} onClick={() => setTab('staff')}>
            Workers &amp; Access
          </button>
          <button className={`nav-item ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}>
            Summary &amp; Reports
          </button>
        </nav>

        <button
          className="btn-secondary"
          onClick={() => {
            setStoredToken(null);
            setStoredRefreshToken(null);
            setUser(null);
          }}
        >
          Sign Out
        </button>
      </aside>

      <main className="workspace">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ fontSize: '1.6rem' }}>{TAB_TITLES[tab]}</h1>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {isOffline && (
              <span style={{ color: 'var(--error)', fontWeight: 700, fontSize: '0.88rem' }}>
                Offline Mode
              </span>
            )}
            <button
              className="btn-secondary"
              onClick={() => setShowNotifications((v) => !v)}
            >
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
            {conflicts.length > 0 && (
              <button
                className="btn-secondary"
                style={{ color: 'var(--error)' }}
                onClick={() => setShowConflicts((v) => !v)}
              >
                Sync Conflicts ({conflicts.length})
              </button>
            )}
            {window.workshopDesktop && (
              <button className="btn-primary" onClick={() => void handleSyncNow()}>
                {pendingSyncCount > 0 ? `Sync Offline (${pendingSyncCount})` : 'Sync Cloud'}
              </button>
            )}
            <button className="btn-secondary" onClick={() => void refreshAll()}>
              Refresh List
            </button>
          </div>
        </div>

        {error && (
          <div className="card" style={{ borderColor: 'var(--error)', color: 'var(--error)', fontWeight: 600 }}>
            {error}
          </div>
        )}
        {successMsg && (
          <div className="card" style={{ borderColor: 'var(--success)', color: 'var(--success)', fontWeight: 600 }}>
            {successMsg}
          </div>
        )}

        {showNotifications && (
          <NotificationsPanel
            notifications={notifications}
            onMarkRead={async (id) => {
              await api.markNotificationRead(id);
              await refreshAll();
            }}
            onMarkAllRead={async () => {
              await api.markAllNotificationsRead();
              await refreshAll();
            }}
            onClose={() => setShowNotifications(false)}
          />
        )}

        {showConflicts && conflicts.length > 0 && (
          <SyncConflictModal
            conflicts={conflicts}
            onDismiss={async (opId) => {
              if (!window.workshopDesktop) return;
              await window.workshopDesktop.dismissOutboxOperation(opId);
              await refreshAll();
            }}
            onRetry={async (opId) => {
              if (!window.workshopDesktop) return;
              await window.workshopDesktop.retryOutboxOperation(opId);
              await handleSyncNow();
            }}
            onClose={() => setShowConflicts(false)}
          />
        )}

        {tab === 'orders' && (
          <OrdersSection
            orders={orders}
            customers={customers}
            users={users}
            onRefresh={refreshAll}
            onSuccess={showSuccess}
            onError={showError}
          />
        )}

        {tab === 'deliveries' && (
          <DeliveriesSection
            orders={orders}
            users={users}
            deliveries={deliveries}
            onRefresh={refreshAll}
            onSuccess={showSuccess}
            onError={showError}
          />
        )}

        {tab === 'payments' && (
          <>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label">Choose an Order to View or Record Payments</label>
                <select
                  className="input"
                  value={paymentOrderId}
                  onChange={(e) => {
                    setPaymentOrderId(e.target.value);
                    void loadPaymentsForOrder(e.target.value);
                  }}
                >
                  <option value="">Choose an order...</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.customer.name} — {o.garments.map((g) => g.garmentType).join(', ')} (Price: KES{' '}
                      {Number(o.totalAmount || 0).toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              {paymentSummary && (
                <div className="summary-grid">
                  <div className="summary-box">
                    <div className="summary-box-label">Total Price</div>
                    <div className="summary-box-value">KES {paymentSummary.totalAmount.toLocaleString()}</div>
                  </div>
                  <div className="summary-box">
                    <div className="summary-box-label">Total Paid So Far</div>
                    <div className="summary-box-value" style={{ color: 'var(--success)' }}>
                      KES {paymentSummary.totalPaid.toLocaleString()}
                    </div>
                  </div>
                  <div className="summary-box">
                    <div className="summary-box-label">Balance Remaining</div>
                    <div
                      className="summary-box-value"
                      style={{ color: paymentSummary.balance > 0 ? 'var(--error)' : 'var(--success)' }}
                    >
                      KES {paymentSummary.balance.toLocaleString()}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <form className="card" onSubmit={handleRecordPayment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={{ fontSize: '1.15rem' }}>Record a New Payment</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr auto', gap: 12, alignItems: 'flex-end' }}>
                <div className="field">
                  <label className="field-label">Amount Paid (KES)</label>
                  <input
                    className="input"
                    type="number"
                    placeholder="e.g. 4000"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">How did they pay?</label>
                  <select
                    className="input"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as 'MPESA' | 'CASH' | 'BANK_TRANSFER' | 'ADJUSTMENT')}
                  >
                    <option value="MPESA">M-Pesa</option>
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="ADJUSTMENT">Discount / Adjustment</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">M-Pesa Code or Receipt Note (Optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. QWE123XYZ or Deposit"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                  />
                </div>

                <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
                  Save Payment
                </button>
              </div>
            </form>

            {paymentSummary && (
              <div className="card">
                <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Payment History for This Order</h3>
                {paymentSummary.payments.length === 0 ? (
                  <p className="field-hint">No payments recorded for this order yet.</p>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Payment Method</th>
                        <th>M-Pesa Code / Note</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paymentSummary.payments.map((p) => (
                        <tr key={p.id}>
                          <td>{new Date(p.paidAt).toLocaleDateString()}</td>
                          <td>{p.method}</td>
                          <td>{p.reference || '—'}</td>
                          <td style={{ fontWeight: 700 }}>KES {Number(p.amount).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'calendar' && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: '1.15rem' }}>Monthly Due Dates</h3>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Shows when customer orders are due and when tailor tasks should be finished.
                </p>
              </div>
              <div className="field" style={{ width: 190 }}>
                <label className="field-label">Choose Month</label>
                <input
                  className="input"
                  type="month"
                  value={calendarMonth}
                  onChange={(e) => setCalendarMonth(e.target.value)}
                />
              </div>
            </div>

            {calendarEvents.length === 0 ? (
              <p style={{ color: 'var(--on-surface-variant)' }}>Nothing is due in this month.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Due Date</th>
                    <th>What is Due</th>
                    <th>Details</th>
                    <th>Assigned Worker</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {calendarEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td>{new Date(ev.date).toLocaleDateString()}</td>
                      <td>{ev.type === 'CUSTOMER_DEADLINE' ? 'Customer Pickup / Delivery' : 'Tailor Task'}</td>
                      <td>{ev.title}</td>
                      <td>{ev.assignee || 'Anyone in workshop'}</td>
                      <td style={{ color: ev.overdue ? 'var(--error)' : 'inherit', fontWeight: ev.overdue ? 700 : 400 }}>
                        {friendlyStatus(ev.status)} {ev.overdue ? '— LATE!' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'customers' && (
          <CustomersSection
            customers={customers}
            onRefresh={refreshAll}
            onSuccess={showSuccess}
            onError={showError}
          />
        )}

        {tab === 'staff' && (
          <StaffSection
            users={users}
            roles={roles}
            onRefresh={refreshAll}
            onSuccess={showSuccess}
            onError={showError}
          />
        )}

        {tab === 'reports' && reportSummary && (
          <>
            <div className="summary-grid">
              <div className="summary-box">
                <div className="summary-box-label">Total Orders</div>
                <div className="summary-box-value">{reportSummary.totalOrders}</div>
              </div>
              <div className="summary-box">
                <div className="summary-box-label">Late Orders</div>
                <div
                  className="summary-box-value"
                  style={{ color: reportSummary.overdueOrders > 0 ? 'var(--error)' : 'var(--success)' }}
                >
                  {reportSummary.overdueOrders}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-box-label">Finished Clothes</div>
                <div className="summary-box-value">{reportSummary.completedGarments}</div>
              </div>
            </div>

            <div className="summary-grid">
              <div className="summary-box">
                <div className="summary-box-label">Total Value of Orders</div>
                <div className="summary-box-value">KES {reportSummary.totalOrderValue.toLocaleString()}</div>
              </div>
              <div className="summary-box">
                <div className="summary-box-label">Money Collected</div>
                <div className="summary-box-value" style={{ color: 'var(--success)' }}>
                  KES {reportSummary.totalCollected.toLocaleString()}
                </div>
              </div>
              <div className="summary-box">
                <div className="summary-box-label">Money Still Owed</div>
                <div
                  className="summary-box-value"
                  style={{ color: reportSummary.outstandingBalance > 0 ? 'var(--error)' : 'var(--success)' }}
                >
                  KES {reportSummary.outstandingBalance.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="card">
              <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Jobs Finished by Each Worker</h3>
              {reportSummary.workerCompletions.length === 0 ? (
                <p className="field-hint">No worker-assigned jobs have been finished yet.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Worker</th>
                      <th>Finished Jobs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportSummary.workerCompletions.map((w) => (
                      <tr key={w.workerId}>
                        <td>{w.workerName}</td>
                        <td style={{ fontWeight: 700 }}>{w.completedTasks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
