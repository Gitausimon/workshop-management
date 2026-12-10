 import { ChangeEvent, DragEvent, FormEvent, useRef, useState } from 'react';
import {
  type AtelierRecord,
  CLOTH_TYPE_PRESETS,
  type InspoPhoto,
  LOWER_BODY_FIELDS,
  MATERIAL_TYPE_PRESETS,
  type PaymentMethod,
  UPPER_BODY_FIELDS,
} from '../types.js';
import { compressInspoImage, createEmptyRecord, generateId, todayIsoDate } from '../storage.js';
import { CloseIcon, PhotoIcon, PlusIcon, TrashIcon } from './Icons.js';

const MAX_BOOKINGS_PER_DATE = 8;

interface Props {
  initialRecord?: AtelierRecord | null;
  existingRecords: AtelierRecord[];
  onSave: (record: AtelierRecord) => Promise<void>;
  onClose: () => void;
}

export function ClientOrderFormModal({ initialRecord, existingRecords, onSave, onClose }: Props) {
  const isEditing = Boolean(initialRecord);
  const [draft, setDraft] = useState<AtelierRecord>(() =>
    initialRecord ? structuredClone(initialRecord) : createEmptyRecord()
  );

  const [initialDepositAmount, setInitialDepositAmount] = useState(() =>
    initialRecord ? '' : ''
  );
  const [initialDepositMethod, setInitialDepositMethod] = useState<PaymentMethod>('MPESA');
  const [initialDepositRef, setInitialDepositRef] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const bookingsOnSelectedDate = draft.pickupDate
    ? existingRecords.filter((r) => r.pickupDate === draft.pickupDate && r.id !== draft.id).length
    : 0;
  const isDateFull = bookingsOnSelectedDate >= MAX_BOOKINGS_PER_DATE;

  async function processFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    setFormError(null);
    try {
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
      if (added.length > 0) {
        setDraft((prev) => ({
          ...prev,
          inspoPhotos: [...prev.inspoPhotos, ...added],
        }));
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not load image');
    } finally {
      setIsUploading(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    void processFiles(e.target.files);
    e.target.value = '';
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    void processFiles(e.dataTransfer.files);
  }

  function handleCopyMeasurements(sourceId: string) {
    const source = existingRecords.find((r) => r.id === sourceId);
    if (!source) return;
    setDraft((prev) => ({
      ...prev,
      measurementUnit: source.measurementUnit,
      upperBody: { ...source.upperBody },
      lowerBody: { ...source.lowerBody },
      customUpper: source.customUpper.map((c) => ({ ...c, id: generateId() })),
      customLower: source.customLower.map((c) => ({ ...c, id: generateId() })),
    }));
  }

  function addCustomMeasurement(zone: 'upper' | 'lower') {
    const item = { id: generateId(), label: '', value: '' };
    setDraft((prev) => ({
      ...prev,
      ...(zone === 'upper'
        ? { customUpper: [...prev.customUpper, item] }
        : { customLower: [...prev.customLower, item] }),
    }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draft.clientName.trim()) {
      setFormError('Please enter the client name.');
      return;
    }
    if (!draft.pickupDate) {
      setFormError('Please select the day she is picking up the clothes.');
      return;
    }
    if (isDateFull) {
      setFormError(
        `This pickup date already has ${MAX_BOOKINGS_PER_DATE} bookings (maximum ${MAX_BOOKINGS_PER_DATE} per day). Please choose another date.`
      );
      return;
    }
    if (!draft.clothType.trim()) {
      setFormError('Please enter or select the type of cloth.');
      return;
    }
    if (!draft.materialType.trim()) {
      setFormError('Please enter or select the type of material.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const nextRecord: AtelierRecord = {
        ...draft,
        clientName: draft.clientName.trim(),
        clientPhone: draft.clientPhone.trim(),
        clothType: draft.clothType.trim(),
        materialType: draft.materialType.trim(),
        materialDetails: draft.materialDetails.trim(),
        notes: draft.notes.trim(),
        customUpper: draft.customUpper.filter((c) => c.label.trim() || c.value.trim()),
        customLower: draft.customLower.filter((c) => c.label.trim() || c.value.trim()),
        totalAmount: Math.max(0, Number(draft.totalAmount) || 0),
        expectedDeposit: Math.max(0, Number(draft.expectedDeposit) || 0),
        depositPaidAt: draft.depositPaid ? draft.depositPaidAt || todayIsoDate() : null,
      };

      // If creating or editing and user entered a deposit payment amount right here
      const depAmt = Number(initialDepositAmount);
      if (nextRecord.depositPaid && depAmt > 0) {
        const alreadyHasDeposit = nextRecord.payments.some((p) => p.kind === 'DEPOSIT');
        if (!alreadyHasDeposit) {
          nextRecord.payments = [
            ...nextRecord.payments,
            {
              id: generateId(),
              amount: depAmt,
              paidAt: nextRecord.depositPaidAt || todayIsoDate(),
              kind: 'DEPOSIT',
              method: initialDepositMethod,
              reference: initialDepositRef.trim(),
              createdAt: new Date().toISOString(),
            },
          ];
        }
      }

      await onSave(nextRecord);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save client record');
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="client-modal-title">
      <form className="modal-sheet" onSubmit={handleSubmit}>
        <div className="modal-header">
          <div>
            <div className="page-eyebrow">{isEditing ? 'Update Client Dossier' : 'New Bespoke Entry'}</div>
            <h2 id="client-modal-title" className="section-heading">
              {isEditing ? draft.clientName || 'Edit Client Order' : 'Add Client, Measurements & Cloth Details'}
            </h2>
          </div>
          <button type="button" className="btn btn-text" onClick={onClose} aria-label="Close modal">
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          {formError && (
            <div className="chip chip-error" style={{ padding: '10px 14px', borderRadius: 12 }}>
              {formError}
            </div>
          )}

          {/* 1. Client & Pickup Day */}
          <section className="form-section">
            <h3 className="section-heading" style={{ fontSize: '1.08rem' }}>
              1. Client &amp; Pickup Day
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', gap: 12 }}>
              <div className="field">
                <label className="field-label">Client Name *</label>
                <input
                  className="m3-input"
                  placeholder="e.g. Wanjiku Mwangi"
                  value={draft.clientName}
                  onChange={(e) => setDraft((p) => ({ ...p, clientName: e.target.value }))}
                  required
                  autoFocus
                />
              </div>

              <div className="field">
                <label className="field-label">Phone Number (Optional)</label>
                <input
                  className="m3-input"
                  placeholder="e.g. +254 712 345 678"
                  value={draft.clientPhone}
                  onChange={(e) => setDraft((p) => ({ ...p, clientPhone: e.target.value }))}
                />
              </div>

              <div className="field">
                <label className="field-label">Pickup Day *</label>
                <input
                  className="m3-input"
                  type="date"
                  value={draft.pickupDate}
                  onChange={(e) => setDraft((p) => ({ ...p, pickupDate: e.target.value }))}
                  required
                />
                {draft.pickupDate && (
                  <span
                    style={{
                      fontSize: 12,
                      marginTop: 4,
                      color: isDateFull ? '#B3261E' : 'var(--md-on-surface-variant)',
                      fontWeight: isDateFull ? 600 : 400,
                    }}
                  >
                    {isDateFull
                      ? `Full (${bookingsOnSelectedDate}/${MAX_BOOKINGS_PER_DATE} booked — pick another date)`
                      : `${bookingsOnSelectedDate}/${MAX_BOOKINGS_PER_DATE} booked on this date`}
                  </span>
                )}
              </div>

              <div className="field">
                <label className="field-label">Order Status</label>
                <select
                  className="m3-select"
                  value={draft.pickupStatus}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      pickupStatus: e.target.value as AtelierRecord['pickupStatus'],
                      pickedUpAt:
                        e.target.value === 'PICKED_UP' ? p.pickedUpAt || todayIsoDate() : null,
                    }))
                  }
                >
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="READY_FOR_PICKUP">Ready for Pickup</option>
                  <option value="PICKED_UP">Picked Up</option>
                </select>
              </div>
            </div>
          </section>

          {/* 2. Cloth Type, Material & Inspo Photo */}
          <section className="form-section">
            <h3 className="section-heading" style={{ fontSize: '1.08rem' }}>
              2. Cloth Type, Material &amp; Inspo Photo
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div className="field">
                <label className="field-label">Type of Cloth *</label>
                <input
                  className="m3-input"
                  placeholder="e.g. Evening Gown, Kitenge Dress..."
                  value={draft.clothType}
                  onChange={(e) => setDraft((p) => ({ ...p, clothType: e.target.value }))}
                  required
                />
                <div className="preset-chips">
                  {CLOTH_TYPE_PRESETS.map((preset) => (
                    <button
                      type="button"
                      key={preset}
                      className={`preset-chip ${draft.clothType === preset ? 'selected' : ''}`}
                      onClick={() => setDraft((p) => ({ ...p, clothType: preset }))}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label className="field-label">Type of Material *</label>
                <input
                  className="m3-input"
                  placeholder="e.g. Silk Satin, Ankara, French Lace..."
                  value={draft.materialType}
                  onChange={(e) => setDraft((p) => ({ ...p, materialType: e.target.value }))}
                  required
                />
                <div className="preset-chips">
                  {MATERIAL_TYPE_PRESETS.map((mat) => (
                    <button
                      type="button"
                      key={mat}
                      className={`preset-chip ${draft.materialType === mat ? 'selected' : ''}`}
                      onClick={() => setDraft((p) => ({ ...p, materialType: mat }))}
                    >
                      {mat}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="field">
              <label className="field-label">Material Color / Yardage / Lining Notes (Optional)</label>
              <input
                className="m3-input"
                placeholder="e.g. Emerald green 4 yards, gold satin lining, invisible back zip"
                value={draft.materialDetails}
                onChange={(e) => setDraft((p) => ({ ...p, materialDetails: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label">Inspo Photo of the Cloth</label>
              <div
                className={`upload-dropzone ${isDragging ? 'dragging' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <PhotoIcon size={26} />
                  <div style={{ fontWeight: 700 }}>
                    {isUploading ? 'Processing photo...' : 'Click to upload or drag & drop inspo photo'}
                  </div>
                  <div className="field-hint">
                    Supports JPG, PNG, WebP — saved directly on your desktop offline
                  </div>
                </div>
              </div>

              {draft.inspoPhotos.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                  {draft.inspoPhotos.map((photo, index) => (
                    <div
                      key={photo.id}
                      style={{
                        position: 'relative',
                        width: 108,
                        borderRadius: 14,
                        overflow: 'hidden',
                        border: '1px solid var(--md-outline)',
                        background: '#fff',
                      }}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.name}
                        style={{ width: '100%', height: 108, objectFit: 'cover', display: 'block' }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            inspoPhotos: p.inspoPhotos.filter((item) => item.id !== photo.id),
                          }))
                        }
                        title="Remove photo"
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          width: 26,
                          height: 26,
                          borderRadius: 9999,
                          background: 'rgba(26,26,26,0.78)',
                          color: '#fff',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <TrashIcon size={13} />
                      </button>
                      {index === 0 && (
                        <div
                          style={{
                            position: 'absolute',
                            bottom: 6,
                            left: 6,
                            background: 'var(--md-primary)',
                            color: '#1A1A1A',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 999,
                          }}
                        >
                          Cover
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 3. Measurements: Upper Body & Lower Body */}
          <section className="form-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h3 className="section-heading" style={{ fontSize: '1.08rem' }}>
                  3. Client Measurements (Upper &amp; Lower Body)
                </h3>
                <div className="field-hint">
                  Enter the measurements you need; empty fields are tucked away neatly on the dossier.
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                {existingRecords.length > 0 && (
                  <select
                    className="m3-select"
                    style={{ width: 220, minHeight: 36, fontSize: '0.82rem' }}
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) handleCopyMeasurements(e.target.value);
                    }}
                  >
                    <option value="">Copy measurements from...</option>
                    {existingRecords
                      .filter((r) => r.id !== draft.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.clientName} ({r.clothType})
                        </option>
                      ))}
                  </select>
                )}

                <div className="segmented" role="group" aria-label="Measurement units">
                  <button
                    type="button"
                    className={`segmented-btn ${draft.measurementUnit === 'cm' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, measurementUnit: 'cm' }))}
                  >
                    cm
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${draft.measurementUnit === 'in' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, measurementUnit: 'in' }))}
                  >
                    inches
                  </button>
                </div>
              </div>
            </div>

            <div className="measurements-two-col">
              {/* Upper Body */}
              <div className="measurement-zone upper">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1rem' }}>Upper Body</div>
                    <div className="field-hint">Bust, waist, shoulders, bodice &amp; sleeves ({draft.measurementUnit})</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-text"
                    style={{ fontSize: '0.78rem', padding: '4px 8px' }}
                    onClick={() => addCustomMeasurement('upper')}
                  >
                    <PlusIcon size={14} /> Custom
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  {UPPER_BODY_FIELDS.map((field) => (
                    <div className="field" key={field.key}>
                      <label className="field-label" style={{ fontSize: '0.78rem' }} title={field.hint}>
                        {field.label}
                      </label>
                      <input
                        className="m3-input tabular"
                        style={{ minHeight: 36, padding: '6px 10px' }}
                        placeholder={draft.measurementUnit}
                        value={draft.upperBody[field.key]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            upperBody: { ...p.upperBody, [field.key]: e.target.value },
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>

                {draft.customUpper.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                    {draft.customUpper.map((c) => (
                      <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '1fr 90px auto', gap: 6 }}>
                        <input
                          className="m3-input"
                          style={{ minHeight: 34 }}
                          placeholder="Label (e.g. Off-shoulder drop)"
                          value={c.label}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              customUpper: p.customUpper.map((x) =>
                                x.id === c.id ? { ...x, label: e.target.value } : x
                              ),
                            }))
                          }
                        />
                        <input
                          className="m3-input tabular"
                          style={{ minHeight: 34 }}
                          placeholder={draft.measurementUnit}
                          value={c.value}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              customUpper: p.customUpper.map((x) =>
                                x.id === c.id ? { ...x, value: e.target.value } : x
                              ),
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-text"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              customUpper: p.customUpper.filter((x) => x.id !== c.id),
                            }))
                          }
                        >
                          <TrashIcon size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Lower Body */}
              <div className="measurement-zone lower">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1rem' }}>Lower Body</div>
                    <div className="field-hint">Hips, thigh, inseam, outseam &amp; skirt length ({draft.measurementUnit})</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-text"
                    style={{ fontSize: '0.78rem', padding: '4px 8px' }}
                    onClick={() => addCustomMeasurement('lower')}
                  >
                    <PlusIcon size={14} /> Custom
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  {LOWER_BODY_FIELDS.map((field) => (
                    <div className="field" key={field.key}>
                      <label className="field-label" style={{ fontSize: '0.78rem' }} title={field.hint}>
                        {field.label}
                      </label>
                      <input
                        className="m3-input tabular"
                        style={{ minHeight: 36, padding: '6px 10px' }}
                        placeholder={draft.measurementUnit}
                        value={draft.lowerBody[field.key]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            lowerBody: { ...p.lowerBody, [field.key]: e.target.value },
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>

                {draft.customLower.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                    {draft.customLower.map((c) => (
                      <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '1fr 90px auto', gap: 6 }}>
                        <input
                          className="m3-input"
                          style={{ minHeight: 34 }}
                          placeholder="Label (e.g. Slit height)"
                          value={c.label}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              customLower: p.customLower.map((x) =>
                                x.id === c.id ? { ...x, label: e.target.value } : x
                              ),
                            }))
                          }
                        />
                        <input
                          className="m3-input tabular"
                          style={{ minHeight: 34 }}
                          placeholder={draft.measurementUnit}
                          value={c.value}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              customLower: p.customLower.map((x) =>
                                x.id === c.id ? { ...x, value: e.target.value } : x
                              ),
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-text"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              customLower: p.customLower.filter((x) => x.id !== c.id),
                            }))
                          }
                        >
                          <TrashIcon size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 4. Deposit & Pricing */}
          <section className="form-section">
            <h3 className="section-heading" style={{ fontSize: '1.08rem' }}>
              4. Pricing &amp; Deposit Tracking
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: 12, alignItems: 'end' }}>
              <div className="field">
                <label className="field-label">Total Agreed Price (KES)</label>
                <input
                  className="m3-input tabular"
                  type="number"
                  min={0}
                  placeholder="e.g. 12000"
                  value={draft.totalAmount || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, totalAmount: Number(e.target.value) || 0 }))}
                />
              </div>

              <div className="field">
                <label className="field-label">Expected Deposit (KES)</label>
                <input
                  className="m3-input tabular"
                  type="number"
                  min={0}
                  placeholder="e.g. 6000"
                  value={draft.expectedDeposit || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, expectedDeposit: Number(e.target.value) || 0 }))}
                />
              </div>

              <div className="field">
                <label className="field-label">Deposit Status</label>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    minHeight: 42,
                    padding: '0 12px',
                    borderRadius: 12,
                    border: '1px solid var(--md-outline)',
                    background: draft.depositPaid ? 'var(--md-success-container)' : '#fff',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: '0.9rem',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={draft.depositPaid}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        depositPaid: e.target.checked,
                        depositPaidAt: e.target.checked ? p.depositPaidAt || todayIsoDate() : null,
                      }))
                    }
                  />
                  <span>{draft.depositPaid ? 'Deposit has been paid' : 'Deposit not paid yet'}</span>
                </label>
              </div>
            </div>

            {draft.depositPaid && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: draft.payments.some((p) => p.kind === 'DEPOSIT')
                    ? '1fr'
                    : '1fr 1fr 1fr 1.2fr',
                  gap: 12,
                  padding: 14,
                  borderRadius: 14,
                  background: '#fff',
                  border: '1px solid var(--md-outline-variant)',
                }}
              >
                <div className="field">
                  <label className="field-label">Date Deposit Was Paid *</label>
                  <input
                    className="m3-input"
                    type="date"
                    value={draft.depositPaidAt || todayIsoDate()}
                    onChange={(e) => setDraft((p) => ({ ...p, depositPaidAt: e.target.value }))}
                    required
                  />
                </div>

                {!draft.payments.some((p) => p.kind === 'DEPOSIT') && (
                  <>
                    <div className="field">
                      <label className="field-label">Deposit Amount Paid (KES)</label>
                      <input
                        className="m3-input tabular"
                        type="number"
                        min={0}
                        placeholder={draft.expectedDeposit ? String(draft.expectedDeposit) : 'e.g. 6000'}
                        value={initialDepositAmount}
                        onChange={(e) => setInitialDepositAmount(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">Payment Method</label>
                      <select
                        className="m3-select"
                        value={initialDepositMethod}
                        onChange={(e) => setInitialDepositMethod(e.target.value as PaymentMethod)}
                      >
                        <option value="MPESA">M-Pesa</option>
                        <option value="CASH">Cash</option>
                        <option value="BANK_TRANSFER">Bank Transfer</option>
                        <option value="CARD">Card</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label">M-Pesa Code / Note</label>
                      <input
                        className="m3-input"
                        placeholder="e.g. TJK82910"
                        value={initialDepositRef}
                        onChange={(e) => setInitialDepositRef(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="field">
              <label className="field-label">Fitting / Style Notes (Optional)</label>
              <textarea
                className="m3-textarea"
                placeholder="Any extra styling preferences, fitting reminders, or alteration notes..."
                value={draft.notes}
                onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
              />
            </div>
          </section>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outlined" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-filled" disabled={saving || isUploading}>
            {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Client Dossier'}
          </button>
        </div>
      </form>
    </div>
  );
}
