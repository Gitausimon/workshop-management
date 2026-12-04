import { FormEvent, useState } from 'react';
import { api } from '../services/api.js';
import {
  type AttachmentDto,
  type DeliveryDto,
  type OrderDto,
  type UserDto,
  friendlyStatus,
} from '../types.js';

interface Props {
  orders: OrderDto[];
  users: UserDto[];
  deliveries: DeliveryDto[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function DeliveriesSection({ orders, users, deliveries, onRefresh, onSuccess, onError }: Props) {
  const [delGarmentId, setDelGarmentId] = useState('');
  const [delRiderId, setDelRiderId] = useState('');
  const [delAddress, setDelAddress] = useState('');
  const [delNotes, setDelNotes] = useState('');

  // Reassign failed or pending delivery
  const [reassignTarget, setReassignTarget] = useState<DeliveryDto | null>(null);
  const [reassignRiderId, setReassignRiderId] = useState('');
  const [reassignAddress, setReassignAddress] = useState('');
  const [reassignNotes, setReassignNotes] = useState('');

  // Proof of delivery photos
  const [proofDelivery, setProofDelivery] = useState<DeliveryDto | null>(null);
  const [proofPhotos, setProofPhotos] = useState<Array<{ att: AttachmentDto; url?: string }>>([]);

  async function handleCreateDelivery(e: FormEvent) {
    e.preventDefault();
    if (!delGarmentId || !delRiderId) {
      onError('Please choose both the approved clothing item and a delivery rider.');
      return;
    }
    const parentOrder = orders.find((o) => o.garments.some((g) => g.id === delGarmentId));
    const targetGarment = parentOrder?.garments.find((g) => g.id === delGarmentId);
    if (!parentOrder || !targetGarment) {
      onError('Selected clothing item not found.');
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
      onSuccess(`Assigned delivery for ${parentOrder.customer.name}.`);
      setDelGarmentId('');
      setDelAddress('');
      setDelNotes('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not assign delivery');
    }
  }

  function startReassign(d: DeliveryDto) {
    setReassignTarget(d);
    setReassignRiderId(d.assignedToId);
    setReassignAddress(d.deliveryAddress);
    setReassignNotes(d.deliveryNotes || '');
  }

  async function handleReassign(e: FormEvent) {
    e.preventDefault();
    if (!reassignTarget || !reassignRiderId) return;
    try {
      await api.reassignDelivery(reassignTarget.id, {
        assignedTo: reassignRiderId,
        deliveryAddress: reassignAddress.trim(),
        deliveryNotes: reassignNotes.trim() || null,
      });
      onSuccess(`Reassigned delivery for ${reassignTarget.customerName}.`);
      setReassignTarget(null);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not reassign delivery');
    }
  }

  async function openProof(d: DeliveryDto) {
    setProofDelivery(d);
    try {
      const res = await api.listAttachments('delivery', d.id);
      const list = res.attachments as AttachmentDto[];
      const withUrls = await Promise.all(
        list.map(async (att) => ({
          att,
          url: att.mimeType.startsWith('image/') ? await api.fetchAttachmentBlobUrl(att.id) : undefined,
        }))
      );
      setProofPhotos(withUrls);
    } catch {
      setProofPhotos([]);
    }
  }

  return (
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

      {reassignTarget && (
        <form className="card" onSubmit={handleReassign} style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Reschedule / Reassign Delivery — {reassignTarget.customerName}</h3>
            <button type="button" className="btn-secondary" onClick={() => setReassignTarget(null)}>
              Cancel
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr 1.5fr auto', gap: 12, alignItems: 'flex-end' }}>
            <div className="field">
              <label className="field-label">Delivery Rider</label>
              <select className="input" value={reassignRiderId} onChange={(e) => setReassignRiderId(e.target.value)} required>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Address</label>
              <input className="input" value={reassignAddress} onChange={(e) => setReassignAddress(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field-label">Notes</label>
              <input className="input" value={reassignNotes} onChange={(e) => setReassignNotes(e.target.value)} />
            </div>
            <button className="btn-primary" type="submit" style={{ height: 42 }}>
              Save &amp; Reassign
            </button>
          </div>
        </form>
      )}

      {proofDelivery && (
        <div className="card" style={{ borderColor: 'var(--primary)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Proof of Delivery — {proofDelivery.customerName}</h3>
            <button className="btn-secondary" onClick={() => setProofDelivery(null)}>
              Close
            </button>
          </div>
          {proofPhotos.length === 0 ? (
            <p className="field-hint">No proof photos uploaded for this delivery.</p>
          ) : (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {proofPhotos.map(({ att, url }) => (
                <div key={att.id} style={{ border: '1px solid var(--outline)', borderRadius: 8, padding: 8, width: 160 }}>
                  {url ? (
                    <img src={url} alt={att.fileName} style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 6 }} />
                  ) : (
                    <div>{att.fileName}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                <th>Actions</th>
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
                  <td style={{ color: d.status === 'FAILED' ? 'var(--error)' : 'inherit', fontWeight: d.status === 'FAILED' ? 700 : 400 }}>
                    {friendlyStatus(d.status)}
                  </td>
                  <td>{d.recipientName || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {d.status !== 'DELIVERED' && (
                        <button className="btn-secondary" onClick={() => startReassign(d)}>
                          Reassign
                        </button>
                      )}
                      <button className="btn-secondary" onClick={() => void openProof(d)}>
                        Proof
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

