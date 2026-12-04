import { FormEvent, useState } from 'react';
import { api } from '../services/api.js';
import {
  type CustomerDto,
  type MeasurementProfileDto,
  formatMeasurementsText,
  parseMeasurementsText,
} from '../types.js';

interface Props {
  customers: CustomerDto[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CustomersSection({ customers, onRefresh, onSuccess, onError }: Props) {
  const [search, setSearch] = useState('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custNotes, setCustNotes] = useState('');

  const [editingCustomer, setEditingCustomer] = useState<CustomerDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Measurement profiles drawer
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDto | null>(null);
  const [profiles, setProfiles] = useState<MeasurementProfileDto[]>([]);
  const [profGarmentType, setProfGarmentType] = useState('');
  const [profUnits, setProfUnits] = useState<'cm' | 'in'>('cm');
  const [profMeasurements, setProfMeasurements] = useState('bust: 90, waist: 72, hips: 96');

  async function handleCreateCustomer(e: FormEvent) {
    e.preventDefault();
    try {
      await api.createCustomer({
        name: custName,
        phone: custPhone,
        notes: custNotes.trim() || undefined,
      });
      onSuccess(`Customer "${custName}" saved.`);
    } catch {
      if (window.workshopDesktop) {
        await window.workshopDesktop.createCustomerOffline({
          name: custName,
          phone: custPhone,
          notes: custNotes.trim() || undefined,
        });
        onSuccess(`Saved "${custName}" offline. Click "Sync Offline Changes" when internet returns.`);
      } else {
        onError('Could not save customer. Check your internet connection.');
        return;
      }
    }
    setCustName('');
    setCustPhone('');
    setCustNotes('');
    await onRefresh();
  }

  function startEdit(c: CustomerDto) {
    setEditingCustomer(c);
    setEditName(c.name);
    setEditPhone(c.phone);
    setEditNotes(c.notes || '');
  }

  async function handleUpdateCustomer(e: FormEvent) {
    e.preventDefault();
    if (!editingCustomer) return;
    try {
      await api.updateCustomer(editingCustomer.id, {
        name: editName.trim(),
        phone: editPhone.trim(),
        notes: editNotes.trim() || null,
        version: editingCustomer.version,
      });
      onSuccess(`Updated "${editName}".`);
    } catch (err) {
      if (window.workshopDesktop && err instanceof TypeError) {
        await window.workshopDesktop.updateCustomerOffline({
          id: editingCustomer.id,
          name: editName.trim(),
          phone: editPhone.trim(),
          notes: editNotes.trim() || null,
          expectedVersion: editingCustomer.version,
        });
        onSuccess(`Updated "${editName}" offline.`);
      } else {
        onError(err instanceof Error ? err.message : 'Could not update customer');
        return;
      }
    }
    setEditingCustomer(null);
    await onRefresh();
  }

  async function openMeasurements(c: CustomerDto) {
    setSelectedCustomer(c);
    try {
      const res = await api.listCustomerMeasurements(c.id);
      setProfiles(res.measurements as MeasurementProfileDto[]);
    } catch {
      setProfiles([]);
      onError('Measurements could not be loaded while offline.');
    }
  }

  async function handleAddMeasurementProfile(e: FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    try {
      await api.createMeasurementProfile(selectedCustomer.id, {
        garmentType: profGarmentType.trim(),
        units: profUnits,
        measurements: parseMeasurementsText(profMeasurements),
      });
      onSuccess(`Saved measurement profile for ${selectedCustomer.name}.`);
      setProfGarmentType('');
      await openMeasurements(selectedCustomer);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save measurement profile');
    }
  }

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
  });

  return (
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

      {editingCustomer && (
        <form className="card" onSubmit={handleUpdateCustomer} style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Edit Customer: {editingCustomer.name}</h3>
            <button type="button" className="btn-secondary" onClick={() => setEditingCustomer(null)}>
              Cancel
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr auto', gap: 12, alignItems: 'flex-end' }}>
            <div className="field">
              <label className="field-label">Name</label>
              <input className="input" value={editName} onChange={(e) => setEditName(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field-label">Phone</label>
              <input className="input" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field-label">Notes</label>
              <input className="input" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            </div>
            <button className="btn-primary" type="submit" style={{ height: 42 }}>
              Update
            </button>
          </div>
        </form>
      )}

      {selectedCustomer && (
        <div className="card" style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ fontSize: '1.1rem' }}>Measurement Profiles — {selectedCustomer.name}</h3>
              <p className="field-hint" style={{ margin: '4px 0 0' }}>
                Saved measurements can be reused on future orders without changing past order snapshots.
              </p>
            </div>
            <button className="btn-secondary" onClick={() => setSelectedCustomer(null)}>
              Close
            </button>
          </div>

          <form onSubmit={handleAddMeasurementProfile} style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 2fr auto', gap: 10, alignItems: 'flex-end' }}>
            <div className="field">
              <label className="field-label">Garment Type</label>
              <input
                className="input"
                placeholder="e.g. Evening Dress"
                value={profGarmentType}
                onChange={(e) => setProfGarmentType(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label">Units</label>
              <select className="input" value={profUnits} onChange={(e) => setProfUnits(e.target.value as 'cm' | 'in')}>
                <option value="cm">cm</option>
                <option value="in">inches (in)</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Measurements (key: value, ...)</label>
              <input
                className="input"
                value={profMeasurements}
                onChange={(e) => setProfMeasurements(e.target.value)}
                required
              />
            </div>
            <button className="btn-primary" type="submit" style={{ height: 42 }}>
              Save Profile
            </button>
          </form>

          {profiles.length === 0 ? (
            <p className="field-hint">No saved measurement profiles for this customer yet.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Garment Type</th>
                  <th>Version</th>
                  <th>Units</th>
                  <th>Measurements</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.id}>
                    <td>{p.garmentType}</td>
                    <td>v{p.version}</td>
                    <td>{p.units}</td>
                    <td>{formatMeasurementsText(p.measurements)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ fontSize: '1.15rem' }}>Saved Customers</h3>
          <input
            className="input"
            style={{ width: 260 }}
            placeholder="Search by name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone Number</th>
              <th>Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>{c.phone}</td>
                <td>{c.notes || '—'}</td>
                <td>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn-secondary" onClick={() => void openMeasurements(c)}>
                      Measurements
                    </button>
                    <button className="btn-secondary" onClick={() => startEdit(c)}>
                      Edit
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

