import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  type AtelierRecord,
  type InspoPhoto,
  LOWER_BODY_FIELDS,
  type PaymentKind,
  type PaymentMethod,
  UPPER_BODY_FIELDS,
} from '../types.js';
import {
  compressInspoImage,
  computePaymentSummary,
  formatDisplayDate,
  formatKes,
  formatShortDate,
  generateId,
  getPickupUrgency,
  todayIsoDate,
} from '../storage.js';
import { CheckIcon, PhotoIcon, PlusIcon, PrinterIcon, RulerIcon, TrashIcon } from './Icons.js';

interface Props {
  record: AtelierRecord;
  onUpdate: (updated: AtelierRecord, message?: string) => Promise<void>;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onOpenLightbox: (src: string, caption: string) => void;
}

export function ClientDossier({ record, onUpdate, onEdit, onDelete, onOpenLightbox }: Props) {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showEmptyMeasurements, setShowEmptyMeasurements] = useState(false);

  // Quick deposit paid inline state
  const [depositDateInput, setDepositDateInput] = useState(todayIsoDate());
  const [depositAmountInput, setDepositAmountInput] = useState(
    record.expectedDeposit > 0 ? String(record.expectedDeposit) : ''
  );

  // Record payment inline state
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payKind, setPayKind] = useState<PaymentKind>('INSTALLMENT');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('MPESA');
  const [payRef, setPayRef] = useState('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const summary = computePaymentSummary(record);
  const urgency = getPickupUrgency(record);

  const safePhotoIdx = Math.min(activePhotoIdx, Math.max(0, record.inspoPhotos.length - 1));
  const activePhoto = record.inspoPhotos[safePhotoIdx] || null;

  const filledUpper = UPPER_BODY_FIELDS.filter(
    (f) => showEmptyMeasurements || record.upperBody[f.key].trim() !== ''
  );
  const filledLower = LOWER_BODY_FIELDS.filter(
    (f) => showEmptyMeasurements || record.lowerBody[f.key].trim() !== ''
  );

  async function handleQuickAddPhoto(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const added: InspoPhoto[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await compressInspoImage(file);
      added.push({
        id: generateId(),
        name: file.name,
        dataUrl,
        addedAt: new Date().toISOString(),
      });
    }
    e.target.value = '';
    if (added.length > 0) {
      await onUpdate(
        { ...record, inspoPhotos: [...record.inspoPhotos, ...added] },
        `Added ${added.length} inspo photo${added.length > 1 ? 's' : ''}.`
      );
      setActivePhotoIdx(record.inspoPhotos.length);
    }
  }

  async function handleMarkDepositPaid() {
    const amt = Number(depositAmountInput) || record.expectedDeposit || 0;
    const payments =
      amt > 0
        ? [
            ...record.payments,
            {
              id: generateId(),
              amount: amt,
              paidAt: depositDateInput || todayIsoDate(),
              kind: 'DEPOSIT' as const,
              method: payMethod,
              reference: 'Deposit',
              createdAt: new Date().toISOString(),
            },
          ]
        : record.payments;

    await onUpdate(
      {
        ...record,
        depositPaid: true,
        depositPaidAt: depositDateInput || todayIsoDate(),
        payments,
      },
      `Deposit marked paid on ${formatShortDate(depositDateInput || todayIsoDate())}.`
    );
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    const amountNum = Number(payAmount);
    if (!amountNum || amountNum <= 0) return;

    const newEntry = {
      id: generateId(),
      amount: amountNum,
      paidAt: payDate || todayIsoDate(),
      kind: payKind,
      method: payMethod,
      reference: payRef.trim(),
      createdAt: new Date().toISOString(),
    };

    const nextDepositPaid = record.depositPaid || payKind === 'DEPOSIT';
    const nextDepositPaidAt =
      record.depositPaidAt || (payKind === 'DEPOSIT' ? newEntry.paidAt : null);

    await onUpdate(
      {
        ...record,
        depositPaid: nextDepositPaid,
        depositPaidAt: nextDepositPaidAt,
        payments: [...record.payments, newEntry],
      },
      `Recorded ${formatKes(amountNum)} payment.`
    );
    setPayAmount('');
    setPayRef('');
  }

  async function handleDeletePayment(paymentId: string) {
    const remaining = record.payments.filter((p) => p.id !== paymentId);
    const remainingDeposit = remaining.find((p) => p.kind === 'DEPOSIT');
    await onUpdate(
      {
        ...record,
        payments: remaining,
        depositPaid: remainingDeposit ? true : record.depositPaid,
        depositPaidAt: remainingDeposit ? remainingDeposit.paidAt : record.depositPaid ? record.depositPaidAt : null,
      },
      'Removed payment entry.'
    );
  }

  const urgencyChipClass =
    urgency.state === 'PICKED_UP'
      ? 'chip-success'
      : urgency.state === 'OVERDUE'
        ? 'chip-error'
        : urgency.state === 'TODAY' || urgency.state === 'SOON'
          ? 'chip-warning'
          : 'chip-neutral';

  return (
    <div className="dossier-stack">
      {/* Top Client Header + Inspo Photo + Specifications */}
      <div className="m3-card-expressive">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 16,
            flexWrap: 'wrap',
            marginBottom: 20,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className={`chip ${urgencyChipClass}`}>{urgency.label}</span>
              <span className={`chip ${summary.depositPaid ? 'chip-success' : 'chip-warning'}`}>
                {summary.depositPaid
                  ? `Deposit paid ${formatShortDate(summary.depositPaidAt)}`
                  : 'Deposit pending'}
              </span>
              {record.pickupStatus === 'READY_FOR_PICKUP' && (
                <span className="chip chip-accent">Ready for pickup</span>
              )}
            </div>
            <h2 className="page-title" style={{ fontSize: '1.85rem' }}>
              {record.clientName}
            </h2>
            {record.clientPhone && (
              <div style={{ color: 'var(--md-on-surface-variant)', marginTop: 2, fontSize: '0.92rem' }}>
                {record.clientPhone}
              </div>
            )}
          </div>

          <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {record.pickupStatus !== 'READY_FOR_PICKUP' && record.pickupStatus !== 'PICKED_UP' && (
              <button
                type="button"
                className="btn btn-tonal"
                onClick={() =>
                  void onUpdate({ ...record, pickupStatus: 'READY_FOR_PICKUP' }, 'Marked ready for pickup.')
                }
              >
                <CheckIcon size={16} /> Mark Ready
              </button>
            )}
            {record.pickupStatus !== 'PICKED_UP' ? (
              <button
                type="button"
                className="btn btn-ink"
                onClick={() =>
                  void onUpdate(
                    { ...record, pickupStatus: 'PICKED_UP', pickedUpAt: todayIsoDate() },
                    `${record.clientName} marked as picked up.`
                  )
                }
              >
                <CheckIcon size={16} /> Mark Picked Up
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-outlined"
                onClick={() =>
                  void onUpdate(
                    { ...record, pickupStatus: 'IN_PROGRESS', pickedUpAt: null },
                    'Re-opened order.'
                  )
                }
              >
                Re-open Order
              </button>
            )}
            <button type="button" className="btn btn-outlined" onClick={onEdit}>
              Edit Dossier
            </button>
            <button type="button" className="btn btn-outlined" onClick={() => window.print()}>
              <PrinterIcon size={16} /> Print Sheet
            </button>
            <button type="button" className="btn btn-danger-soft" onClick={() => void onDelete()}>
              <TrashIcon size={16} />
            </button>
          </div>
        </div>

        <div className="dossier-hero">
          {/* Inspo Photo Showcase */}
          <div className="inspo-frame">
            {activePhoto ? (
              <>
                <img
                  src={activePhoto.dataUrl}
                  alt={`${record.clientName} inspo`}
                  className="inspo-main-img"
                  onClick={() =>
                    onOpenLightbox(activePhoto.dataUrl, `${record.clientName} — ${record.clothType}`)
                  }
                />
                <div className="inspo-strip no-print">
                  {record.inspoPhotos.map((p, idx) => (
                    <img
                      key={p.id}
                      src={p.dataUrl}
                      alt={p.name}
                      className={`inspo-mini ${idx === safePhotoIdx ? 'active' : ''}`}
                      onClick={() => setActivePhotoIdx(idx)}
                    />
                  ))}
                  <button
                    type="button"
                    className="btn btn-outlined"
                    style={{ minHeight: 44, padding: '0 10px', fontSize: '0.76rem' }}
                    onClick={() => photoInputRef.current?.click()}
                    title="Add another inspo photo"
                  >
                    <PlusIcon size={14} />
                  </button>
                </div>
              </>
            ) : (
              <div
                style={{
                  flex: 1,
                  padding: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  gap: 10,
                  color: 'var(--md-on-surface-variant)',
                }}
              >
                <PhotoIcon size={32} />
                <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>No inspo photo yet</div>
                <button
                  type="button"
                  className="btn btn-tonal no-print"
                  style={{ fontSize: '0.82rem' }}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <PlusIcon size={15} /> Upload Inspo Photo
                </button>
              </div>
            )}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleQuickAddPhoto(e)}
            />
          </div>

          {/* Core Order Specs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="specs-grid">
              <div className="spec-tile">
                <div className="spec-tile-label">Pickup Day</div>
                <div className="spec-tile-value tabular">{formatDisplayDate(record.pickupDate)}</div>
              </div>
              <div className="spec-tile">
                <div className="spec-tile-label">Type of Cloth</div>
                <div className="spec-tile-value">{record.clothType || '—'}</div>
              </div>
              <div className="spec-tile">
                <div className="spec-tile-label">Type of Material</div>
                <div className="spec-tile-value">{record.materialType || '—'}</div>
              </div>
              <div className="spec-tile">
                <div className="spec-tile-label">Deposit Paid Date</div>
                <div className="spec-tile-value tabular">
                  {summary.depositPaid ? formatDisplayDate(summary.depositPaidAt) : 'Not paid yet'}
                </div>
              </div>
            </div>

            {record.materialDetails && (
              <div className="spec-tile">
                <div className="spec-tile-label">Material Color / Yardage / Trim</div>
                <div style={{ marginTop: 4, fontSize: '0.93rem' }}>{record.materialDetails}</div>
              </div>
            )}

            {record.notes && (
              <div className="spec-tile">
                <div className="spec-tile-label">Atelier Fitting Notes</div>
                <div style={{ marginTop: 4, fontSize: '0.93rem', whiteSpace: 'pre-wrap' }}>{record.notes}</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Measurements: Upper Body & Lower Body */}
      <div className="m3-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            marginBottom: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RulerIcon size={20} />
            <div>
              <h3 className="section-heading">Body Measurements ({record.measurementUnit})</h3>
              <div className="field-hint">Separated by Upper Body and Lower Body for cutting precision</div>
            </div>
          </div>
          <div className="no-print" style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => setShowEmptyMeasurements((v) => !v)}
            >
              {showEmptyMeasurements ? 'Hide Empty Fields' : 'Show All Fields'}
            </button>
            <button type="button" className="btn btn-tonal" onClick={onEdit}>
              Update Measurements
            </button>
          </div>
        </div>

        <div className="measurements-two-col">
          <div className="measurement-zone upper">
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>Upper Body Measurements</div>
            {filledUpper.length === 0 && record.customUpper.length === 0 ? (
              <p className="field-hint" style={{ marginTop: 10 }}>
                No upper body measurements recorded yet.
              </p>
            ) : (
              <table className="measurement-table">
                <tbody>
                  {filledUpper.map((f) => (
                    <tr key={f.key}>
                      <td>{f.label}</td>
                      <td>
                        {record.upperBody[f.key]
                          ? `${record.upperBody[f.key]} ${record.measurementUnit}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  {record.customUpper.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}</td>
                      <td>{c.value ? `${c.value} ${record.measurementUnit}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="measurement-zone lower">
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>Lower Body Measurements</div>
            {filledLower.length === 0 && record.customLower.length === 0 ? (
              <p className="field-hint" style={{ marginTop: 10 }}>
                No lower body measurements recorded yet.
              </p>
            ) : (
              <table className="measurement-table">
                <tbody>
                  {filledLower.map((f) => (
                    <tr key={f.key}>
                      <td>{f.label}</td>
                      <td>
                        {record.lowerBody[f.key]
                          ? `${record.lowerBody[f.key]} ${record.measurementUnit}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  {record.customLower.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}</td>
                      <td>{c.value ? `${c.value} ${record.measurementUnit}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Deposit & Payments Ledger */}
      <div className="m3-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <h3 className="section-heading">Deposit &amp; Payment History</h3>
            <div className="field-hint">
              {summary.depositPaid
                ? `Deposit confirmed paid on ${formatDisplayDate(summary.depositPaidAt)}`
                : 'Track when the deposit is paid and every installment toward the final balance.'}
            </div>
          </div>
          <span className={`chip ${summary.balance === 0 && summary.totalAmount > 0 ? 'chip-success' : 'chip-accent'}`}>
            {summary.progressPercent}% Paid
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 14 }}>
          <div className="spec-tile">
            <div className="spec-tile-label">Total Price</div>
            <div className="spec-tile-value tabular">{formatKes(summary.totalAmount)}</div>
          </div>
          <div className="spec-tile">
            <div className="spec-tile-label">Expected Deposit</div>
            <div className="spec-tile-value tabular">{formatKes(summary.expectedDeposit)}</div>
          </div>
          <div className="spec-tile">
            <div className="spec-tile-label">Total Paid</div>
            <div className="spec-tile-value tabular" style={{ color: 'var(--md-success)' }}>
              {formatKes(summary.totalPaid)}
            </div>
          </div>
          <div className="spec-tile">
            <div className="spec-tile-label">Remaining Balance</div>
            <div
              className="spec-tile-value tabular"
              style={{ color: summary.balance > 0 ? 'var(--md-error)' : 'var(--md-success)' }}
            >
              {formatKes(summary.balance)}
            </div>
          </div>
        </div>

        <div className="progress-track" style={{ marginBottom: 18 }}>
          <div
            className={`progress-fill ${summary.balance === 0 && summary.totalAmount > 0 ? 'complete' : ''}`}
            style={{ width: `${summary.progressPercent}%` }}
          />
        </div>

        {/* Quick Mark Deposit Paid if still pending */}
        {!summary.depositPaid && (
          <div
            className="no-print"
            style={{
              background: 'var(--md-warning-container)',
              borderRadius: 16,
              padding: 14,
              display: 'grid',
              gridTemplateColumns: '1.3fr 1fr 1fr auto',
              gap: 10,
              alignItems: 'end',
              marginBottom: 18,
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--md-on-warning-container)' }}>
                Deposit Not Recorded Yet
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--md-on-warning-container)', opacity: 0.85 }}>
                Confirm the date she paid her deposit
              </div>
            </div>
            <div className="field">
              <label className="field-label">Date Paid</label>
              <input
                className="m3-input"
                type="date"
                value={depositDateInput}
                onChange={(e) => setDepositDateInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label">Deposit Amount (KES)</label>
              <input
                className="m3-input tabular"
                type="number"
                min={0}
                placeholder="e.g. 5000"
                value={depositAmountInput}
                onChange={(e) => setDepositAmountInput(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-ink" onClick={() => void handleMarkDepositPaid()}>
              Mark Deposit Paid
            </button>
          </div>
        )}

        {/* Record Payment Inline Form */}
        <form
          className="no-print"
          onSubmit={(e) => void handleRecordPayment(e)}
          style={{
            background: 'var(--md-surface-container-low)',
            borderRadius: 16,
            padding: 14,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr 1fr 1.2fr auto',
            gap: 10,
            alignItems: 'end',
            marginBottom: 18,
          }}
        >
          <div className="field">
            <label className="field-label">Payment Type</label>
            <select
              className="m3-select"
              value={payKind}
              onChange={(e) => setPayKind(e.target.value as PaymentKind)}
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
              placeholder="e.g. 3000"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Date Paid</label>
            <input
              className="m3-input"
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Method</label>
            <select
              className="m3-select"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
            >
              <option value="MPESA">M-Pesa</option>
              <option value="CASH">Cash</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CARD">Card</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label">Code / Note</label>
            <input
              className="m3-input"
              placeholder="Optional receipt code"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-filled" style={{ whiteSpace: 'nowrap' }}>
            + Add Payment
          </button>
        </form>

        {/* Payment Table */}
        {record.payments.length === 0 ? (
          <div className="field-hint">No payments recorded for this client yet.</div>
        ) : (
          <table className="m3-table">
            <thead>
              <tr>
                <th>Date Paid</th>
                <th>Type</th>
                <th>Method</th>
                <th>Reference / Note</th>
                <th>Amount</th>
                <th className="no-print">Action</th>
              </tr>
            </thead>
            <tbody>
              {[...record.payments]
                .sort((a, b) => b.paidAt.localeCompare(a.paidAt))
                .map((p) => (
                  <tr key={p.id}>
                    <td className="tabular">{formatShortDate(p.paidAt)}</td>
                    <td>
                      <span className={`chip ${p.kind === 'DEPOSIT' ? 'chip-accent' : 'chip-neutral'}`}>
                        {p.kind}
                      </span>
                    </td>
                    <td>{p.method}</td>
                    <td>{p.reference || '—'}</td>
                    <td className="tabular" style={{ fontWeight: 700 }}>
                      {formatKes(p.amount)}
                    </td>
                    <td className="no-print">
                      <button
                        type="button"
                        className="btn btn-text"
                        style={{ padding: '4px 8px', minHeight: 30 }}
                        onClick={() => void handleDeletePayment(p.id)}
                        title="Remove payment"
                      >
                        <TrashIcon size={15} />
                      </button>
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
