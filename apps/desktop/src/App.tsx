import { FormEvent, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getStoredToken, setStoredToken } from './services/api.js';

type Tab = 'orders' | 'deliveries' | 'payments' | 'calendar' | 'customers' | 'staff' | 'reports';

interface UserDto {
  id: string;
  name: string;
  identifier: string;
  active: boolean;
  roles: Array<{ id: string; name: string }>;
}

interface RoleDto {
  id: string;
  name: string;
  description: string | null;
}

interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  notes?: string;
}

interface OrderDto {
  id: string;
  status: string;
  customerDeadline: string;
  totalAmount?: string | number;
  customer: { id: string; name: string; phone: string };
  garments: Array<{
    id: string;
    garmentType: string;
    quantity: number;
    productionStatus: string;
    qualityStatus: string;
    fulfilmentStatus: string;
  }>;
}

interface CalendarEventDto {
  id: string;
  type: 'CUSTOMER_DEADLINE' | 'TASK_DEADLINE';
  date: string;
  title: string;
  assignee?: string;
  status: string;
  overdue: boolean;
}

interface PaymentSummaryDto {
  orderId: string;
  totalAmount: number;
  totalPaid: number;
  balance: number;
  payments: Array<{
    id: string;
    amount: string | number;
    method: string;
    reference: string | null;
    paidAt: string;
  }>;
}

interface DeliveryDto {
  id: string;
  assignedToId: string;
  status: string;
  scheduledAt: string | null;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryNotes: string | null;
  recipientName: string | null;
  items: Array<{
    id: string;
    garmentId: string;
    garmentType: string;
    quantity: number;
  }>;
}

function friendlyStatus(status: string): string {
  const map: Record<string, string> = {
    PENDING: 'Waiting to start',
    IN_PROGRESS: 'Being sewn',
    COMPLETED: 'Finished',
    REWORK: 'Needs fixing',
    PASSED: 'Approved',
    FAILED: 'Did not pass',
    NOT_READY: 'Not ready',
    READY: 'Ready for customer',
    DISPATCHED: 'Sent for delivery',
    TODO: 'Waiting to start',
    PAUSED: 'Paused',
    PROBLEM: 'Has a problem',
    ACTIVE: 'In progress',
    ASSIGNED: 'Assigned to rider',
    COLLECTED: 'Picked up by rider',
    OUT_FOR_DELIVERY: 'On the way',
    DELIVERED: 'Delivered',
  };
  return map[status] || status;
}

export function App() {
  const [user, setUser] = useState<{ id: string; name: string; roles: string[] } | null>(null);
  const [tab, setTab] = useState<Tab>('orders');
  const [identifier, setIdentifier] = useState('admin@stylesbygathoni.com');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryDto[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventDto[]>([]);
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

  // Customer form
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custNotes, setCustNotes] = useState('');

  // New Order + Garment form
  const [orderCustomerId, setOrderCustomerId] = useState('');
  const [orderDeadline, setOrderDeadline] = useState(() =>
    new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  );
  const [orderTotal, setOrderTotal] = useState('8500');
  const [garmentType, setGarmentType] = useState('');
  const [garmentQty, setGarmentQty] = useState('1');
  const [garmentNotes, setGarmentNotes] = useState('');
  const [garmentMeasurements, setGarmentMeasurements] = useState('bust: 90, waist: 72, hips: 96');

  // New Task form
  const [taskGarmentId, setTaskGarmentId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskDeadline, setTaskDeadline] = useState(() =>
    new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  );

  // Payments tab state
  const [paymentOrderId, setPaymentOrderId] = useState('');
  const [paymentSummary, setPaymentSummary] = useState<PaymentSummaryDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'MPESA' | 'CASH' | 'BANK_TRANSFER' | 'ADJUSTMENT'>('MPESA');
  const [payRef, setPayRef] = useState('');

  // Staff creation form
  const [workerName, setWorkerName] = useState('');
  const [workerIdentifier, setWorkerIdentifier] = useState('');
  const [workerPassword, setWorkerPassword] = useState('');
  const [workerRoleId, setWorkerRoleId] = useState('');

  // Delivery dispatch form
  const [delGarmentId, setDelGarmentId] = useState('');
  const [delRiderId, setDelRiderId] = useState('');
  const [delAddress, setDelAddress] = useState('');
  const [delNotes, setDelNotes] = useState('');

  // Calendar month filter
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().toISOString().slice(0, 7));

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null));
  }, []);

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

      const [oRes, cRes, uRes, rRes, calRes, delRes, repRes] = await Promise.all([
        api.listOrders(),
        api.listCustomers(),
        api.listUsers(),
        api.listRoles(),
        api.getCalendar(from, to),
        api.listAllDeliveries(),
        api.getReportsSummary(),
      ]);
      const loadedOrders = oRes.orders as OrderDto[];
      const loadedCustomers = cRes.customers as CustomerDto[];
      const loadedRoles = rRes.roles as RoleDto[];
      const loadedUsers = uRes.users as UserDto[];
      setOrders(loadedOrders);
      setCustomers(loadedCustomers);
      setUsers(loadedUsers);
      setRoles(loadedRoles);
      setCalendarEvents(calRes.events as CalendarEventDto[]);
      setDeliveries(delRes.deliveries as DeliveryDto[]);
      setReportSummary(repRes.summary);

      if (!orderCustomerId && loadedCustomers.length > 0) {
        setOrderCustomerId(loadedCustomers[0].id);
      }
      const allGarments = loadedOrders.flatMap((o) => o.garments);
      if (!taskGarmentId && allGarments.length > 0) {
        setTaskGarmentId(allGarments[0].id);
      }
      if (!paymentOrderId && loadedOrders.length > 0) {
        setPaymentOrderId(loadedOrders[0].id);
        await loadPaymentsForOrder(loadedOrders[0].id);
      } else if (paymentOrderId) {
        await loadPaymentsForOrder(paymentOrderId);
      }
      if (!workerRoleId && loadedRoles.length > 0) {
        const tailor = loadedRoles.find((r) => r.name === 'Tailor');
        setWorkerRoleId((tailor || loadedRoles[0]).id);
      }
    } catch {
      if (window.workshopDesktop) {
        const local = await window.workshopDesktop.listLocalCustomers();
        setCustomers(local);
      }
    }

    if (window.workshopDesktop) {
      const pending = await window.workshopDesktop.listPendingOutbox();
      setPendingSyncCount(pending.length);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, [user, calendarMonth]);

  useEffect(() => {
    if (!user) return;
    const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
    const refresh = () => void refreshAll();
    socket.on('order:created', refresh);
    socket.on('task:created', refresh);
    socket.on('task:updated', refresh);
    socket.on('quality:checked', refresh);
    socket.on('delivery:assigned', refresh);
    socket.on('delivery:completed', refresh);
    socket.on('garment:collected', refresh);
    return () => {
      socket.disconnect();
    };
  }, [user]);

  function showSuccess(msg: string) {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4000);
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.login(identifier.trim(), password);
      setStoredToken(res.token);
      setUser(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  }

  async function handleCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createCustomer({
        name: custName,
        phone: custPhone,
        notes: custNotes.trim() || undefined,
      });
      showSuccess(`Customer "${custName}" saved.`);
    } catch {
      if (window.workshopDesktop) {
        await window.workshopDesktop.createCustomerOffline({
          name: custName,
          phone: custPhone,
          notes: custNotes.trim() || undefined,
        });
        showSuccess(`Saved "${custName}" offline. Click "Save Offline Changes" when internet returns.`);
      } else {
        setError('Could not save customer. Check your internet connection.');
        return;
      }
    }
    setCustName('');
    setCustPhone('');
    setCustNotes('');
    await refreshAll();
  }

  function parseMeasurementsText(text: string): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const part of text.split(',')) {
      const [k, v] = part.split(':').map((s) => s.trim());
      if (!k || !v) continue;
      const num = Number(v);
      out[k] = Number.isNaN(num) ? v : num;
    }
    return out;
  }

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!orderCustomerId) {
      setError('Please add a customer first in the "Customers" tab.');
      return;
    }
    try {
      await api.createOrder({
        customerId: orderCustomerId,
        customerDeadline: new Date(`${orderDeadline}T17:00:00Z`).toISOString(),
        totalAmount: Number(orderTotal) || 0,
        garments: [
          {
            garmentType: garmentType.trim(),
            quantity: Number(garmentQty) || 1,
            designNotes: garmentNotes.trim() || undefined,
            fulfilmentMethod: 'DELIVERY',
            measurementSnapshot: {
              units: 'cm',
              measurements: parseMeasurementsText(garmentMeasurements),
            },
          },
        ],
      });
      showSuccess(`Added "${garmentType}" to the order list and tailor queue.`);
      setGarmentType('');
      setGarmentNotes('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create order');
    }
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!taskGarmentId) {
      setError('Please select a piece of clothing first.');
      return;
    }
    try {
      await api.createTask({
        garmentId: taskGarmentId,
        title: taskTitle.trim(),
        assignedTo: taskAssigneeId || null,
        internalDeadline: taskDeadline ? new Date(`${taskDeadline}T17:00:00Z`).toISOString() : null,
      });
      showSuccess(`Task "${taskTitle}" added to the workshop queue.`);
      setTaskTitle('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add task');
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
    try {
      await api.recordPayment(paymentOrderId, {
        amount: amountNum,
        method: payMethod,
        reference: payRef.trim() || undefined,
      });
      showSuccess(`Recorded payment of KES ${amountNum.toLocaleString()}.`);
      setPayAmount('');
      setPayRef('');
      await loadPaymentsForOrder(paymentOrderId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record payment');
    }
  }

  async function handleCreateWorker(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!workerRoleId) {
      setError('Please choose a job role.');
      return;
    }
    try {
      await api.createUser({
        name: workerName.trim(),
        identifier: workerIdentifier.trim(),
        password: workerPassword,
        roleIds: [workerRoleId],
      });
      showSuccess(`Created worker account for "${workerName}".`);
      setWorkerName('');
      setWorkerIdentifier('');
      setWorkerPassword('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create worker account');
    }
  }

  async function handleSyncNow() {
    if (!window.workshopDesktop) return;
    const pending = await window.workshopDesktop.listPendingOutbox();
    if (!pending.length) return;
    const deviceId = await window.workshopDesktop.getDeviceId();
    const res = await api.pushSync({
      deviceId,
      operations: pending.map((op) => ({ ...op, deviceId })),
    });
    const acceptedIds = (res.results as Array<{ operationId: string; status: string }>)
      .filter((r) => r.status === 'ACCEPTED' || r.status === 'DUPLICATE')
      .map((r) => r.operationId);
    if (acceptedIds.length) {
      await window.workshopDesktop.markOperationsSynced(acceptedIds);
    }
    showSuccess('All offline changes have been saved to the cloud.');
    await refreshAll();
  }

  async function handleCreateDelivery(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!delGarmentId || !delRiderId) {
      setError('Please choose both the approved clothing item and a delivery rider.');
      return;
    }
    const parentOrder = orders.find((o) => o.garments.some((g) => g.id === delGarmentId));
    const targetGarment = parentOrder?.garments.find((g) => g.id === delGarmentId);
    if (!parentOrder || !targetGarment) {
      setError('Selected clothing item not found.');
      return;
    }
    try {
      await api.createDelivery({
        assignedTo: delRiderId,
        customerNameSnapshot: parentOrder.customer.name,
        customerPhoneSnapshot: parentOrder.customer.phone,
        deliveryAddress: delAddress.trim(),
        deliveryNotes: delNotes.trim() || undefined,
        items: [{ garmentId: targetGarment.id, quantity: targetGarment.quantity }],
      });
      showSuccess(`Assigned delivery for ${parentOrder.customer.name}.`);
      setDelGarmentId('');
      setDelAddress('');
      setDelNotes('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign delivery');
    }
  }

  async function handlePassQuality(garmentId: string) {
    await api.submitQualityCheck(garmentId, { result: 'PASSED', notes: 'Approved by Administrator' });
    showSuccess('Clothes approved and ready for customer pickup or delivery.');
    await refreshAll();
  }

  async function handleFailQuality(garmentId: string) {
    await api.submitQualityCheck(garmentId, { result: 'FAILED', notes: 'Needs fixing' });
    showSuccess('Sent back to tailors for fixing.');
    await refreshAll();
  }

  async function handleCustomerPickup(garmentId: string) {
    await api.collectGarmentAtWorkshop(garmentId);
    showSuccess('Marked as picked up by the customer at the shop.');
    await refreshAll();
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

  const allGarments = orders.flatMap((o) =>
    o.garments.map((g) => ({
      id: g.id,
      label: `${o.customer.name} — ${g.garmentType} (${g.quantity} pcs)`,
    }))
  );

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
            Clothes & Orders
          </button>
          <button className={`nav-item ${tab === 'deliveries' ? 'active' : ''}`} onClick={() => setTab('deliveries')}>
            Deliveries
          </button>
          <button className={`nav-item ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>
            Payments & Money
          </button>
          <button className={`nav-item ${tab === 'calendar' ? 'active' : ''}`} onClick={() => setTab('calendar')}>
            Due Dates Calendar
          </button>
          <button className={`nav-item ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>
            Customers
          </button>
          <button className={`nav-item ${tab === 'staff' ? 'active' : ''}`} onClick={() => setTab('staff')}>
            Workers & Access
          </button>
          <button className={`nav-item ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}>
            Summary & Reports
          </button>
        </nav>

        <button
          className="btn-secondary"
          onClick={() => {
            setStoredToken(null);
            setUser(null);
          }}
        >
          Sign Out
        </button>
      </aside>

      <main className="workspace">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1 style={{ fontSize: '1.6rem' }}>
            {tab === 'orders'
              ? 'Clothes, Orders & Tailor Tasks'
              : tab === 'deliveries'
                ? 'Deliveries & Rider Dispatch'
                : tab === 'payments'
                  ? 'Payments & Money Tracking'
                  : tab === 'calendar'
                    ? 'Due Dates Calendar'
                    : tab === 'customers'
                      ? 'Customers'
                      : 'Workers & Job Roles'}
          </h1>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {pendingSyncCount > 0 && (
              <button className="btn-primary" onClick={handleSyncNow}>
                Save Offline Changes ({pendingSyncCount})
              </button>
            )}
            <button className="btn-secondary" onClick={() => refreshAll()}>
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

        {tab === 'orders' && (
          <>
            <form className="card" onSubmit={handleCreateOrder} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <h3 style={{ fontSize: '1.15rem' }}>Step 1: Add New Clothes Order</h3>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Fill this in when a customer brings a new outfit to make. It will automatically appear on the tailors&apos; phones.
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label className="field-label">Who is the Customer?</label>
                  <select
                    className="input"
                    value={orderCustomerId}
                    onChange={(e) => setOrderCustomerId(e.target.value)}
                    required
                  >
                    <option value="">Choose a customer...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">When does the Customer want it?</label>
                  <input
                    className="input"
                    type="date"
                    value={orderDeadline}
                    onChange={(e) => setOrderDeadline(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">Total Price (KES)</label>
                  <input
                    className="input"
                    type="number"
                    placeholder="e.g. 8500"
                    value={orderTotal}
                    onChange={(e) => setOrderTotal(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr', gap: 12 }}>
                <div className="field">
                  <label className="field-label">What are we making? (Clothing Name)</label>
                  <input
                    className="input"
                    placeholder="e.g. Emerald Evening Dress"
                    value={garmentType}
                    onChange={(e) => setGarmentType(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">How many pieces?</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={garmentQty}
                    onChange={(e) => setGarmentQty(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">Measurements (in cm)</label>
                  <input
                    className="input"
                    placeholder="bust: 90, waist: 72, hips: 96"
                    value={garmentMeasurements}
                    onChange={(e) => setGarmentMeasurements(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1 }}>
                  <label className="field-label">Style & Fabric Notes (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Silk fabric, gold zipper at the back"
                    value={garmentNotes}
                    onChange={(e) => setGarmentNotes(e.target.value)}
                  />
                </div>
                <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
                  Save Order & Send to Tailors
                </button>
              </div>
            </form>

            <form className="card" onSubmit={handleCreateTask} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <h3 style={{ fontSize: '1.15rem' }}>Step 2: Add an Extra Task for a Tailor (Optional)</h3>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Use this if one outfit needs separate jobs like cutting, beading, or ironing with its own deadline.
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1.5fr 1fr auto', gap: 12, alignItems: 'flex-end' }}>
                <div className="field">
                  <label className="field-label">Which Clothing Item?</label>
                  <select
                    className="input"
                    value={taskGarmentId}
                    onChange={(e) => setTaskGarmentId(e.target.value)}
                    required
                  >
                    <option value="">Choose clothing...</option>
                    {allGarments.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">What needs to be done?</label>
                  <input
                    className="input"
                    placeholder="e.g. Beading & Hemming"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">Which Tailor?</label>
                  <select
                    className="input"
                    value={taskAssigneeId}
                    onChange={(e) => setTaskAssigneeId(e.target.value)}
                  >
                    <option value="">Any Tailor (Shared Queue)</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">Finish By Date</label>
                  <input
                    className="input"
                    type="date"
                    value={taskDeadline}
                    onChange={(e) => setTaskDeadline(e.target.value)}
                  />
                </div>

                <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
                  Add Task
                </button>
              </div>
            </form>

            <div className="card">
              <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>All Current Orders</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Clothes</th>
                    <th>Sewing Status</th>
                    <th>Inspection</th>
                    <th>Due Date</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td>{o.customer.name}</td>
                      <td>{o.garments.map((g) => `${g.garmentType} (${g.quantity} pcs)`).join(', ')}</td>
                      <td>{o.garments.map((g) => friendlyStatus(g.productionStatus)).join(', ')}</td>
                      <td>{o.garments.map((g) => friendlyStatus(g.qualityStatus)).join(', ')}</td>
                      <td>{new Date(o.customerDeadline).toLocaleDateString()}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {o.garments
                            .filter((g) => g.productionStatus === 'COMPLETED' && g.qualityStatus === 'PENDING')
                            .map((g) => (
                              <div key={g.id} style={{ display: 'flex', gap: 6 }}>
                                <button className="btn-primary" onClick={() => handlePassQuality(g.id)}>
                                  Approve Clothes
                                </button>
                                <button className="btn-secondary" onClick={() => handleFailQuality(g.id)}>
                                  Needs Fixing
                                </button>
                              </div>
                            ))}
                          {o.garments
                            .filter((g) => g.qualityStatus === 'PASSED' && g.fulfilmentStatus === 'READY')
                            .map((g) => (
                              <button key={g.id} className="btn-secondary" onClick={() => handleCustomerPickup(g.id)}>
                                Customer Picked Up
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'deliveries' && (
          <>
            <form className="card" onSubmit={handleCreateDelivery} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <h3 style={{ fontSize: '1.15rem' }}>Send Approved Clothes for Delivery</h3>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Only clothes that have been approved (&quot;Approve Clothes&quot;) can be sent to a delivery rider. The rider will only see the customer name, phone, and address.
                </p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 12 }}>
                <div className="field">
                  <label className="field-label">Which Approved Clothes?</label>
                  <select
                    className="input"
                    value={delGarmentId}
                    onChange={(e) => setDelGarmentId(e.target.value)}
                    required
                  >
                    <option value="">Choose approved clothes...</option>
                    {orders.flatMap((o) =>
                      o.garments
                        .filter((g) => g.qualityStatus === 'PASSED' && g.fulfilmentStatus === 'READY')
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {o.customer.name} — {g.garmentType} ({g.quantity} pcs)
                          </option>
                        ))
                    )}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">Which Delivery Rider?</label>
                  <select
                    className="input"
                    value={delRiderId}
                    onChange={(e) => setDelRiderId(e.target.value)}
                    required
                  >
                    <option value="">Choose a rider...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.roles.map((r) => r.name).join(', ')})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.5fr auto', gap: 12, alignItems: 'flex-end' }}>
                <div className="field">
                  <label className="field-label">Delivery Address</label>
                  <input
                    className="input"
                    placeholder="e.g. Kilimani, Yaya Centre Gate 2"
                    value={delAddress}
                    onChange={(e) => setDelAddress(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label">Instructions for Rider (Optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Call customer when at the gate"
                    value={delNotes}
                    onChange={(e) => setDelNotes(e.target.value)}
                  />
                </div>
                <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
                  Assign Delivery
                </button>
              </div>
            </form>

            <div className="card">
              <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>All Deliveries</h3>
              {deliveries.length === 0 ? (
                <p className="field-hint">No deliveries assigned yet.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Clothes</th>
                      <th>Address</th>
                      <th>Status</th>
                      <th>Received By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.map((d) => (
                      <tr key={d.id}>
                        <td>
                          {d.customerName}
                          <div className="field-hint">{d.customerPhone}</div>
                        </td>
                        <td>{d.items.map((i) => `${i.garmentType} (${i.quantity} pcs)`).join(', ')}</td>
                        <td>{d.deliveryAddress}</td>
                        <td>{friendlyStatus(d.status)}</td>
                        <td>{d.recipientName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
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
          <>
            <form className="card" onSubmit={handleCreateCustomer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={{ fontSize: '1.15rem' }}>Add a New Customer</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr auto', gap: 12, alignItems: 'flex-end' }}>
                <div className="field">
                  <label className="field-label">Customer Full Name</label>
                  <input
                    className="input"
                    placeholder="e.g. Wanjiku Mwangi"
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label">Phone Number</label>
                  <input
                    className="input"
                    placeholder="e.g. +254712345678"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="field-label">Notes (Optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Prefers loose fit"
                    value={custNotes}
                    onChange={(e) => setCustNotes(e.target.value)}
                  />
                </div>
                <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
                  Save Customer
                </button>
              </div>
            </form>

            <div className="card">
              <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Saved Customers</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone Number</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{c.phone}</td>
                      <td>{c.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'staff' && (
          <>
            <form className="card" onSubmit={handleCreateWorker} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <h3 style={{ fontSize: '1.15rem' }}>Add a New Worker Account</h3>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Create a login for a tailor or delivery rider so they can use the app on their phone.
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
              <h3 style={{ fontSize: '1.15rem', marginBottom: 12 }}>All Workers</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Login Email / Phone</th>
                    <th>Job Role</th>
                    <th>Account Status</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.name}</td>
                      <td>{u.identifier}</td>
                      <td>{u.roles.map((r) => r.name).join(', ')}</td>
                      <td>{u.active ? 'Active' : 'Turned Off'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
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
