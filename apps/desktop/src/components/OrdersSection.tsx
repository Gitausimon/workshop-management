import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { api } from '../services/api.js';
import {
  type AttachmentDto,
  type CustomerDto,
  type MeasurementProfileDto,
  type OrderDto,
  type UserDto,
  formatMeasurementsText,
  friendlyStatus,
  parseMeasurementsText,
} from '../types.js';

interface Props {
  orders: OrderDto[];
  customers: CustomerDto[];
  users: UserDto[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function OrdersSection({ orders, customers, users, onRefresh, onSuccess, onError }: Props) {
  const [orderCustomerId, setOrderCustomerId] = useState(customers[0]?.id || '');
  const [customerProfiles, setCustomerProfiles] = useState<MeasurementProfileDto[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [orderDeadline, setOrderDeadline] = useState(() =>
    new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  );
  const [orderTotal, setOrderTotal] = useState('8500');
  const [garmentType, setGarmentType] = useState('');
  const [garmentQty, setGarmentQty] = useState('1');
  const [garmentUnits, setGarmentUnits] = useState<'cm' | 'in'>('cm');
  const [garmentFulfilment, setGarmentFulfilment] = useState<'DELIVERY' | 'COLLECTION'>('DELIVERY');
  const [garmentNotes, setGarmentNotes] = useState('');
  const [garmentMeasurements, setGarmentMeasurements] = useState('bust: 90, waist: 72, hips: 96');

  // Extra task form
  const [taskGarmentId, setTaskGarmentId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskDeadline, setTaskDeadline] = useState(() =>
    new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  );

  // Edit order modal/panel
  const [editingOrder, setEditingOrder] = useState<OrderDto | null>(null);
  const [editDeadline, setEditDeadline] = useState('');
  const [editStatus, setEditStatus] = useState('ACTIVE');
  const [editNotes, setEditNotes] = useState('');

  // Garment attachments panel
  const [photoGarment, setPhotoGarment] = useState<{ id: string; label: string } | null>(null);
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});

  // QC notes per garment
  const [qcNotesById, setQcNotesById] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!orderCustomerId && customers.length > 0) {
      setOrderCustomerId(customers[0].id);
    }
  }, [customers, orderCustomerId]);

  useEffect(() => {
    if (!orderCustomerId) {
      setCustomerProfiles([]);
      return;
    }
    api
      .listCustomerMeasurements(orderCustomerId)
      .then((res) => setCustomerProfiles(res.measurements as MeasurementProfileDto[]))
      .catch(() => setCustomerProfiles([]));
  }, [orderCustomerId]);

  const allGarments = orders.flatMap((o) =>
    o.garments.map((g) => ({
      id: g.id,
      label: `${o.customer.name} — ${g.garmentType} (${g.quantity} pcs)`,
    }))
  );

  useEffect(() => {
    if (!taskGarmentId && allGarments.length > 0) {
      setTaskGarmentId(allGarments[0].id);
    }
  }, [allGarments, taskGarmentId]);

  function handleSelectProfile(profileId: string) {
    setSelectedProfileId(profileId);
    const prof = customerProfiles.find((p) => p.id === profileId);
    if (!prof) return;
    if (!garmentType) setGarmentType(prof.garmentType);
    setGarmentUnits(prof.units);
    setGarmentMeasurements(formatMeasurementsText(prof.measurements));
  }

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    if (!orderCustomerId) {
      onError('Please add a customer first in the "Customers" tab.');
      return;
    }
    const selectedProfile = customerProfiles.find((p) => p.id === selectedProfileId);
    const payload = {
      customerId: orderCustomerId,
      customerDeadline: new Date(`${orderDeadline}T17:00:00Z`).toISOString(),
      totalAmount: Number(orderTotal) || 0,
      garments: [
        {
          garmentType: garmentType.trim(),
          quantity: Number(garmentQty) || 1,
          designNotes: garmentNotes.trim() || undefined,
          fulfilmentMethod: garmentFulfilment,
          measurementSnapshot: {
            units: garmentUnits,
            measurements: parseMeasurementsText(garmentMeasurements),
            ...(selectedProfile ? { sourceProfileVersion: selectedProfile.version } : {}),
          },
        },
      ],
    };

    try {
      await api.createOrder(payload);
      onSuccess(`Added "${garmentType}" to the order list and tailor queue.`);
    } catch (err) {
      if (window.workshopDesktop && err instanceof TypeError) {
        await window.workshopDesktop.createOrderOffline(payload);
        onSuccess(`Saved order "${garmentType}" offline. Sync when internet returns.`);
      } else {
        onError(err instanceof Error ? err.message : 'Could not create order');
        return;
      }
    }

    setGarmentType('');
    setGarmentNotes('');
    setSelectedProfileId('');
    await onRefresh();
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!taskGarmentId) {
      onError('Please select a piece of clothing first.');
      return;
    }
    const payload = {
      garmentId: taskGarmentId,
      title: taskTitle.trim(),
      assignedTo: taskAssigneeId || null,
      internalDeadline: taskDeadline ? new Date(`${taskDeadline}T17:00:00Z`).toISOString() : null,
    };
    try {
      await api.createTask(payload);
      onSuccess(`Task "${taskTitle}" added to the workshop queue.`);
    } catch (err) {
      if (window.workshopDesktop && err instanceof TypeError) {
        await window.workshopDesktop.createTaskOffline(payload);
        onSuccess(`Saved task "${taskTitle}" offline.`);
      } else {
        onError(err instanceof Error ? err.message : 'Could not add task');
        return;
      }
    }
    setTaskTitle('');
    await onRefresh();
  }

  function startEditOrder(o: OrderDto) {
    setEditingOrder(o);
    setEditDeadline(o.customerDeadline.slice(0, 10));
    setEditStatus(o.status);
    setEditNotes(o.notes || '');
  }

  async function handleUpdateOrder(e: FormEvent) {
    e.preventDefault();
    if (!editingOrder) return;
    const payload = {
      status: editStatus,
      customerDeadline: new Date(`${editDeadline}T17:00:00Z`).toISOString(),
      notes: editNotes.trim() || null,
      version: editingOrder.version,
    };
    try {
      await api.updateOrder(editingOrder.id, payload);
      onSuccess('Order updated.');
    } catch (err) {
      if (window.workshopDesktop && err instanceof TypeError) {
        await window.workshopDesktop.updateOrderOffline({
          id: editingOrder.id,
          ...payload,
          expectedVersion: editingOrder.version,
        });
        onSuccess('Order updated offline.');
      } else {
        onError(err instanceof Error ? err.message : 'Could not update order');
        return;
      }
    }
    setEditingOrder(null);
    await onRefresh();
  }

  async function handleQuality(garmentId: string, result: 'PASSED' | 'FAILED') {
    try {
      const notes =
        (qcNotesById[garmentId] || '').trim() ||
        (result === 'PASSED' ? 'Approved by Administrator' : 'Needs fixing');
      await api.submitQualityCheck(garmentId, { result, notes });
      onSuccess(
        result === 'PASSED'
          ? 'Clothes approved and ready for customer pickup or delivery.'
          : 'Sent back to tailors for fixing.'
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Quality check failed');
    }
  }

  async function handleCustomerPickup(garmentId: string) {
    try {
      await api.collectGarmentAtWorkshop(garmentId);
      onSuccess('Marked as picked up by the customer at the shop.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not mark pickup');
    }
  }

  async function openPhotos(garmentId: string, label: string) {
    setPhotoGarment({ id: garmentId, label });
    try {
      const res = await api.listAttachments('garment', garmentId);
      const list = res.attachments as AttachmentDto[];
      setAttachments(list);
      const urls: Record<string, string> = {};
      for (const att of list) {
        if (att.mimeType.startsWith('image/')) {
          urls[att.id] = await api.fetchAttachmentBlobUrl(att.id);
        }
      }
      setPreviewUrls(urls);
    } catch {
      setAttachments([]);
    }
  }

  async function handleUploadPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !photoGarment) return;
    try {
      await api.uploadAttachment('garment', photoGarment.id, file);
      onSuccess(`Uploaded "${file.name}".`);
      await openPhotos(photoGarment.id, photoGarment.label);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <>
      <form className="card" onSubmit={handleCreateOrder} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h3 style={{ fontSize: '1.15rem' }}>Step 1: Add New Clothes Order</h3>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            Fill this in when a customer brings a new outfit to make. It will automatically appear on the tailors&apos; phones.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: 12 }}>
          <div className="field">
            <label className="field-label">Who is the Customer?</label>
            <select
              className="input"
              value={orderCustomerId}
              onChange={(e) => {
                setOrderCustomerId(e.target.value);
                setSelectedProfileId('');
              }}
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
            <label className="field-label">Saved Measurements (Optional)</label>
            <select
              className="input"
              value={selectedProfileId}
              onChange={(e) => handleSelectProfile(e.target.value)}
            >
              <option value="">Enter manually below...</option>
              {customerProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.garmentType} (v{p.version}, {p.units})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">Customer Due Date</label>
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

        <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 0.7fr 0.7fr 1fr 1.8fr', gap: 12 }}>
          <div className="field">
            <label className="field-label">What are we making?</label>
            <input
              className="input"
              placeholder="e.g. Emerald Evening Dress"
              value={garmentType}
              onChange={(e) => setGarmentType(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="field-label">Pieces</label>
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
            <label className="field-label">Units</label>
            <select
              className="input"
              value={garmentUnits}
              onChange={(e) => setGarmentUnits(e.target.value as 'cm' | 'in')}
            >
              <option value="cm">cm</option>
              <option value="in">in</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label">Handover</label>
            <select
              className="input"
              value={garmentFulfilment}
              onChange={(e) => setGarmentFulfilment(e.target.value as 'DELIVERY' | 'COLLECTION')}
            >
              <option value="DELIVERY">Delivery</option>
              <option value="COLLECTION">Shop Pickup</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label">Measurements ({garmentUnits})</label>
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
            <label className="field-label">Style &amp; Fabric Notes (optional)</label>
            <input
              className="input"
              placeholder="e.g. Silk fabric, gold zipper at the back"
              value={garmentNotes}
              onChange={(e) => setGarmentNotes(e.target.value)}
            />
          </div>
          <button className="btn-primary" type="submit" style={{ height: 42, whiteSpace: 'nowrap' }}>
            Save Order &amp; Send to Tailors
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

      {editingOrder && (
        <form className="card" onSubmit={handleUpdateOrder} style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Edit Order — {editingOrder.customer.name}</h3>
            <button type="button" className="btn-secondary" onClick={() => setEditingOrder(null)}>
              Cancel
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: 12, alignItems: 'flex-end' }}>
            <div className="field">
              <label className="field-label">Due Date</label>
              <input className="input" type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field-label">Order Status</label>
              <select className="input" value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                <option value="ACTIVE">In Progress</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Order Notes</label>
              <input className="input" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            </div>
            <button className="btn-primary" type="submit" style={{ height: 42 }}>
              Save Changes
            </button>
          </div>
        </form>
      )}

      {photoGarment && (
        <div className="card" style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Reference Photos — {photoGarment.label}</h3>
            <button className="btn-secondary" onClick={() => setPhotoGarment(null)}>
              Close
            </button>
          </div>
          <div>
            <label className="btn-primary" style={{ display: 'inline-block' }}>
              Upload Reference Photo / PDF
              <input type="file" accept="image/*,application/pdf" style={{ display: 'none' }} onChange={handleUploadPhoto} />
            </label>
          </div>
          {attachments.length === 0 ? (
            <p className="field-hint">No photos uploaded for this garment yet.</p>
          ) : (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {attachments.map((att) => (
                <div key={att.id} style={{ border: '1px solid var(--outline)', borderRadius: 8, padding: 8, width: 160 }}>
                  {previewUrls[att.id] ? (
                    <img src={previewUrls[att.id]} alt={att.fileName} style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 6 }} />
                  ) : (
                    <div style={{ height: 110, display: 'grid', placeItems: 'center', background: 'var(--surface-container)' }}>
                      PDF
                    </div>
                  )}
                  <div className="field-hint" style={{ marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {att.fileName}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                <td>
                  {o.customer.name}
                  <div className="field-hint">{friendlyStatus(o.status)}</div>
                </td>
                <td>{o.garments.map((g) => `${g.garmentType} (${g.quantity} pcs)`).join(', ')}</td>
                <td>{o.garments.map((g) => friendlyStatus(g.productionStatus)).join(', ')}</td>
                <td>{o.garments.map((g) => friendlyStatus(g.qualityStatus)).join(', ')}</td>
                <td>{new Date(o.customerDeadline).toLocaleDateString()}</td>
                <td>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button className="btn-secondary" onClick={() => startEditOrder(o)}>
                      Edit
                    </button>
                    {o.garments.map((g) => (
                      <button
                        key={`photo-${g.id}`}
                        className="btn-secondary"
                        onClick={() => void openPhotos(g.id, `${o.customer.name} — ${g.garmentType}`)}
                      >
                        Photos
                      </button>
                    ))}
                    {o.garments
                      .filter((g) => g.productionStatus === 'COMPLETED' && g.qualityStatus === 'PENDING')
                      .map((g) => (
                        <div key={g.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            className="input"
                            style={{ width: 140, padding: '6px 8px', fontSize: '0.82rem' }}
                            placeholder="QC note..."
                            value={qcNotesById[g.id] || ''}
                            onChange={(e) =>
                              setQcNotesById((prev) => ({ ...prev, [g.id]: e.target.value }))
                            }
                          />
                          <button className="btn-primary" onClick={() => void handleQuality(g.id, 'PASSED')}>
                            Approve Clothes
                          </button>
                          <button className="btn-secondary" onClick={() => void handleQuality(g.id, 'FAILED')}>
                            Needs Fixing
                          </button>
                        </div>
                      ))}
                    {o.garments
                      .filter((g) => g.qualityStatus === 'PASSED' && g.fulfilmentStatus === 'READY')
                      .map((g) => (
                        <button key={g.id} className="btn-secondary" onClick={() => void handleCustomerPickup(g.id)}>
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
  );
}

