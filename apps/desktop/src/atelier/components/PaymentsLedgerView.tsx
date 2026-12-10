import { FormEvent, useMemo, useState } from 'react';
import type { AtelierRecord, PaymentKind, PaymentMethod } from '../types.js';
import {
  computePaymentSummary,
  formatKes,
  formatShortDate,
  generateId,
  todayIsoDate,
} from '../storage.js';

interface Props {
  records: AtelierRecord[];
  onUpdateRecord: (updated: AtelierRecord, message?: string) => Promise<void>;
  onSelectClient: (id: string) => void;
}

type LedgerFilter = 'all' | 'deposit_pending' | 'deposit_paid' | 'balance_owed' | 'settled';

export function PaymentsLedgerView({ records, onUpdateRecord, onSelectClient }: Props) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [search, setSearch] = useState('');

  // Quick payment form across any client
  const [selectedOrderId, setSelectedOrderId] = useState(records[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState(todayIsoDate());
  const [kind, setKind] = useState<PaymentKind>('DEPOSIT');
  const [method, setMethod] = useState<PaymentMethod>('MPESA');
  const [reference, setReference] = useState('');

  const totals = useMemo(() => {
    let totalOrderValue = 0;
    let totalCollected = 0;
    let totalBalance = 0;
    let depositsPending = 0;

    for (const r of records) {
      const s = computePaymentSummary(r);
      totalOrderValue += s.totalAmount;
      totalCollected += s.totalPaid;
      totalBalance += s.balance;
      if (!s.depositPaid) depositsPending += 1;
    }

    return { totalOrderValue, totalCollected, totalBalance, depositsPending };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (q) {
        const match =
          r.clientName.toLowerCase().includes(q) ||
          r.clothType.toLowerCase().includes(q) ||
          r.materialType.toLowerCase().includes(q);
        if (!match) return false;
      }
      const s = computePaymentSummary(r);
      if (filter === 'deposit_pending') return !s.depositPaid;
      if (filter === 'deposit_paid') return s.depositPaid;
      if (filter === 'balance_owed') return s.balance > 0;
      if (filter === 'settled') return s.totalAmount > 0 && s.balance === 0;
      return true;
    });
  }, [records, filter, search]);

  const allTransactions = useMemo(() => {
    return records
      .flatMap((r) =>
        r.payments.map((p) => ({
          ...p,
          recordId: r.id,
          clientName: r.clientName,
          clothType: r.clothType,
        }))
      )
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  }, [records]);

  async function handleQuickPayment(e: FormEvent) {
    e.preventDefault();
    const target = records.find((r) => r.id === selectedOrderId) || records[0];
    const amt = Number(amount);
    if (!target || !amt || amt <= 0) return;

    const entry = {
      id: generateId(),
      amount: amt,
      paidAt: paidAt || todayIsoDate(),
      kind,
      method,
      reference: reference.trim(),
      createdAt: new Date().toISOString(),
    };

    const depositPaid = target.depositPaid || kind === 'DEPOSIT';
    const depositPaidAt = target.depositPaidAt || (kind === 'DEPOSIT' ? entry.paidAt : null);

    await onUpdateRecord(
      {
        ...target,
        depositPaid,
        depositPaidAt,
        payments: [...target.payments, entry],
      },
      `Recorded ${formatKes(amt)} for ${target.clientName}.`
    );
    setAmount('');
    setReference('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Financial KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
        <div className="kpi-tile">
          <div className="kpi-label">Total Agreed Value</div>
          <div className="kpi-value tabular">{formatKes(totals.totalOrderValue)}</div>
          <div className="kpi-note">{records.length} client orders</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Total Collected</div>
          <div className="kpi-value tabular" style={{ color: 'var(--md-success)' }}>
            {formatKes(totals.totalCollected)}
          </div>
          <div className="kpi-note">{allTransactions.length} payments logged</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Outstanding Balance</div>
          <div
            className="kpi-value tabular"
            style={{ color: totals.totalBalance > 0 ? 'var(--md-error)' : 'var(--md-success)' }}
          >
            {formatKes(totals.totalBalance)}
          </div>
          <div className="kpi-note">Remaining across active clothes</div>
        </div>
        <div className="kpi-tile highlight">
          <div className="kpi-label">Deposits Pending</div>
          <div className="kpi-value tabular">{totals.depositsPending}</div>
          <div className="kpi-note">Clients without a recorded deposit</div>
        </div>
      </div>

      {/* Record Payment Form */}
      {records.length > 0 && (
        <form className="m3-card" onSubmit={(e) => void handleQuickPayment(e)}>
          <h3 className="section-heading" style={{ marginBottom: 12 }}>
            Record Deposit or Payment
          </h3>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.4fr 1fr 0.9fr 1fr 1fr 1.1fr auto',
              gap: 10,
              alignItems: 'end',
            }}
          >
            <div className="field">
              <label className="field-label">Client</label>
              <select
                className="m3-select"
                value={selectedOrderId || records[0]?.id || ''}
                onChange={(e) => setSelectedOrderId(e.target.value)}
              >
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.clientName} — {r.clothType}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Type</label>
              <select
                className="m3-select"
                value={kind}
                onChange={(e) => setKind(e.target.value as PaymentKind)}
              >
                <option value="DEPOSIT">Deposit</option>
                <option value="INSTALLMENT">Installment</option>
                <option value="BALANCE">Final Balance</option>
                <option value="ADJUSTMENT">Adjustment</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Amount (KES)</label>
              <input
                className="m3-input tabular"
                type="number"
                min={1}
                placeholder="5000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label">Date Paid</label>
              <input
                className="m3-input"
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label">Method</label>
              <select
                className="m3-select"
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              >
                <option value="MPESA">M-Pesa</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank</option>
                <option value="CARD">Card</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Reference</label>
              <input
                className="m3-input"
                placeholder="M-Pesa code / note"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-filled" style={{ whiteSpace: 'nowrap' }}>
              Save Payment
            </button>
          </div>
        </form>
      )}

      {/* Client Deposit & Balance Table */}
      <div className="m3-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 14,
          }}
        >
          <div className="filter-pills">
            {(
              [
                ['all', 'All Clients'],
                ['deposit_pending', 'Deposit Pending'],
                ['deposit_paid', 'Deposit Paid'],
                ['balance_owed', 'Balance Owed'],
                ['settled', 'Fully Paid'],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`filter-pill ${filter === key ? 'active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            className="m3-input"
            style={{ width: 250 }}
            placeholder="Search client or cloth..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filteredRecords.length === 0 ? (
          <div className="field-hint">No matching client payment records.</div>
        ) : (
          <table className="m3-table">
            <thead>
              <tr>
                <th>Client Name</th>
                <th>Cloth &amp; Pickup Day</th>
                <th>Deposit Paid Date</th>
                <th>Total Price</th>
                <th>Paid So Far</th>
                <th>Balance</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.map((r) => {
                const s = computePaymentSummary(r);
                return (
                  <tr key={r.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => onSelectClient(r.id)}
                        style={{ fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}
                      >
                        {r.clientName}
                      </button>
                    </td>
                    <td>
                      <div>{r.clothType}</div>
                      <div className="field-hint tabular">Pickup: {formatShortDate(r.pickupDate)}</div>
                    </td>
                    <td>
                      {s.depositPaid ? (
                        <span className="chip chip-success tabular">
                          Paid {formatShortDate(s.depositPaidAt)}
                        </span>
                      ) : (
                        <span className="chip chip-warning">Pending</span>
                      )}
                    </td>
                    <td className="tabular">{formatKes(s.totalAmount)}</td>
                    <td className="tabular" style={{ color: 'var(--md-success)', fontWeight: 700 }}>
                      {formatKes(s.totalPaid)}
                    </td>
                    <td
                      className="tabular"
                      style={{
                        color: s.balance > 0 ? 'var(--md-error)' : 'var(--md-success)',
                        fontWeight: 700,
                      }}
                    >
                      {formatKes(s.balance)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outlined"
                        style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.8rem' }}
                        onClick={() => onSelectClient(r.id)}
                      >
                        Open Dossier
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Chronological Transaction History */}
      <div className="m3-card">
        <h3 className="section-heading" style={{ marginBottom: 12 }}>
          All Recorded Payments Timeline
        </h3>
        {allTransactions.length === 0 ? (
          <div className="field-hint">No payments have been logged yet.</div>
        ) : (
          <table className="m3-table">
            <thead>
              <tr>
                <th>Date Paid</th>
                <th>Client</th>
                <th>Cloth</th>
                <th>Type</th>
                <th>Method</th>
                <th>Reference</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {allTransactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="tabular">{formatShortDate(tx.paidAt)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => onSelectClient(tx.recordId)}
                      style={{ fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}
                    >
                      {tx.clientName}
                    </button>
                  </td>
                  <td>{tx.clothType}</td>
                  <td>
                    <span className={`chip ${tx.kind === 'DEPOSIT' ? 'chip-accent' : 'chip-neutral'}`}>
                      {tx.kind}
                    </span>
                  </td>
                  <td>{tx.method}</td>
                  <td>{tx.reference || '—'}</td>
                  <td className="tabular" style={{ fontWeight: 700 }}>
                    {formatKes(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
