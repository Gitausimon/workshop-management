import { useMemo, useState } from 'react';
import type { AtelierRecord } from '../types.js';
import { formatDisplayDate, formatKes, getPickupUrgency, todayIsoDate } from '../storage.js';
import { computePaymentSummary } from '../storage.js';

interface Props {
  records: AtelierRecord[];
  onSelectClient: (id: string) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function PickupCalendarView({ records, onSelectClient }: Props) {
  const [monthStr, setMonthStr] = useState(() => todayIsoDate().slice(0, 7));
  const today = todayIsoDate();

  const [year, month] = monthStr.split('-').map(Number);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;

    const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];
    // Leading days from previous month
    const prevMonthDays = new Date(year, month - 1, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const dt = new Date(year, month - 2, d);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d, inMonth: true });
    }
    // Trailing days to complete 6 rows or full week
    while (cells.length % 7 !== 0) {
      const idx = cells.length - startOffset - daysInMonth + 1;
      const dt = new Date(year, month, idx);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      cells.push({ iso, dayNum: dt.getDate(), inMonth: false });
    }
    return cells;
  }, [year, month]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, AtelierRecord[]>();
    for (const r of records) {
      if (!r.pickupDate) continue;
      const list = map.get(r.pickupDate) || [];
      list.push(r);
      map.set(r.pickupDate, list);
    }
    return map;
  }, [records]);

  const sortedAgenda = useMemo(() => {
    return [...records]
      .filter((r) => r.pickupDate.startsWith(monthStr))
      .sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));
  }, [records, monthStr]);

  function shiftMonth(delta: number) {
    const dt = new Date(year, month - 1 + delta, 1);
    setMonthStr(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
  }

  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="m3-card-expressive">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            marginBottom: 18,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="page-eyebrow">Pickup Schedule</div>
            <h2 className="section-heading" style={{ fontSize: '1.5rem' }}>
              {monthLabel}
            </h2>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn btn-outlined" onClick={() => shiftMonth(-1)}>
              Prev Month
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => setMonthStr(today.slice(0, 7))}
            >
              Today
            </button>
            <button type="button" className="btn btn-outlined" onClick={() => shiftMonth(1)}>
              Next Month
            </button>
            <input
              className="m3-input"
              type="month"
              style={{ width: 170 }}
              value={monthStr}
              onChange={(e) => e.target.value && setMonthStr(e.target.value)}
            />
          </div>
        </div>

        <div className="calendar-grid" style={{ marginBottom: 6 }}>
          {WEEKDAYS.map((day) => (
            <div key={day} className="calendar-weekday">
              {day}
            </div>
          ))}
        </div>

        <div className="calendar-grid">
          {calendarCells.map((cell) => {
            const items = recordsByDate.get(cell.iso) || [];
            const isToday = cell.iso === today;
            return (
              <div
                key={cell.iso}
                className={`calendar-day ${!cell.inMonth ? 'muted' : ''} ${isToday ? 'today' : ''}`}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span
                    className="tabular"
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: isToday ? 800 : 600,
                      color: isToday ? 'var(--md-primary-ink)' : 'var(--md-on-surface)',
                    }}
                  >
                    {cell.dayNum}
                  </span>
                  {items.length > 0 && (
                    <span style={{ fontSize: '0.7rem', color: 'var(--md-on-surface-variant)', fontWeight: 700 }}>
                      {items.length}
                    </span>
                  )}
                </div>

                {items.map((item) => {
                  const urg = getPickupUrgency(item);
                  const bg =
                    urg.state === 'PICKED_UP'
                      ? 'var(--md-success-container)'
                      : urg.state === 'OVERDUE'
                        ? 'var(--md-error-container)'
                        : urg.state === 'TODAY' || urg.state === 'SOON'
                          ? 'var(--md-warning-container)'
                          : 'var(--md-primary-container)';
                  const fg =
                    urg.state === 'PICKED_UP'
                      ? 'var(--md-on-success-container)'
                      : urg.state === 'OVERDUE'
                        ? 'var(--md-on-error-container)'
                        : 'var(--md-on-primary-container)';

                  return (
                    <button
                      type="button"
                      key={item.id}
                      className="calendar-event-pill"
                      style={{ background: bg, color: fg }}
                      onClick={() => onSelectClient(item.id)}
                      title={`${item.clientName} — ${item.clothType}`}
                    >
                      {item.clientName} · {item.clothType}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Agenda List for Selected Month */}
      <div className="m3-card">
        <h3 className="section-heading" style={{ marginBottom: 12 }}>
          Clients Picking Up in {monthLabel}
        </h3>
        {sortedAgenda.length === 0 ? (
          <div className="field-hint">No client pickups scheduled for this month.</div>
        ) : (
          <table className="m3-table">
            <thead>
              <tr>
                <th>Pickup Day</th>
                <th>Client Name</th>
                <th>Cloth &amp; Material</th>
                <th>Deposit Status</th>
                <th>Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sortedAgenda.map((r) => {
                const urg = getPickupUrgency(r);
                const pay = computePaymentSummary(r);
                return (
                  <tr key={r.id}>
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      {formatDisplayDate(r.pickupDate)}
                    </td>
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
                      {r.clothType} <span style={{ color: 'var(--md-on-surface-variant)' }}>({r.materialType})</span>
                    </td>
                    <td>
                      <span className={`chip ${pay.depositPaid ? 'chip-success' : 'chip-warning'}`}>
                        {pay.depositPaid ? 'Paid' : 'Pending'}
                      </span>
                    </td>
                    <td className="tabular" style={{ fontWeight: 700 }}>
                      {formatKes(pay.balance)}
                    </td>
                    <td>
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
                      >
                        {urg.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
