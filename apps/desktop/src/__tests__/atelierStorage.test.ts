import { describe, expect, it } from 'vitest';
import {
  computePaymentSummary,
  countFilledMeasurements,
  createEmptyRecord,
  exportAtelierBackup,
  getPickupUrgency,
  parseAtelierBackup,
  syncDepositFields,
} from '../atelier/storage.js';

describe('Atelier Desktop Storage & Domain Logic', () => {
  it('computes payment summary and tracks deposit paid date from payments', () => {
    const rec = createEmptyRecord();
    rec.clientName = 'Achieng Otieno';
    rec.clothType = 'Evening Gown';
    rec.materialType = 'Silk Satin';
    rec.totalAmount = 15000;
    rec.expectedDeposit = 7500;
    rec.payments = [
      {
        id: 'p1',
        amount: 7500,
        paidAt: '2026-12-01',
        kind: 'DEPOSIT',
        method: 'MPESA',
        reference: 'TJK9012',
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'p2',
        amount: 2500,
        paidAt: '2026-12-05',
        kind: 'INSTALLMENT',
        method: 'CASH',
        reference: '',
        createdAt: '2026-12-05T10:00:00Z',
      },
    ];

    const synced = syncDepositFields(rec);
    expect(synced.depositPaid).toBe(true);
    expect(synced.depositPaidAt).toBe('2026-12-01');

    const summary = computePaymentSummary(synced);
    expect(summary.totalPaid).toBe(10000);
    expect(summary.balance).toBe(5000);
    expect(summary.progressPercent).toBe(67);
    expect(summary.depositPaid).toBe(true);
    expect(summary.depositPaidAt).toBe('2026-12-01');
  });

  it('counts filled upper and lower body measurements including custom entries', () => {
    const rec = createEmptyRecord();
    rec.upperBody.bust = '92';
    rec.upperBody.waist = '74';
    rec.customUpper.push({ id: 'cu1', label: 'Off-shoulder drop', value: '12' });
    rec.lowerBody.fullHip = '102';
    rec.lowerBody.skirtDressLength = '110';

    expect(countFilledMeasurements(rec)).toEqual({
      upperCount: 3,
      lowerCount: 2,
    });
  });

  it('classifies pickup date urgency accurately', () => {
    const base = createEmptyRecord();
    base.pickupStatus = 'IN_PROGRESS';

    expect(getPickupUrgency({ ...base, pickupDate: '2026-12-06' }, '2026-12-08')).toEqual({
      state: 'OVERDUE',
      daysDiff: -2,
      label: '2 days overdue',
    });
    expect(getPickupUrgency({ ...base, pickupDate: '2026-12-08' }, '2026-12-08')).toEqual({
      state: 'TODAY',
      daysDiff: 0,
      label: 'Pickup today',
    });
    expect(getPickupUrgency({ ...base, pickupDate: '2026-12-10' }, '2026-12-08')).toEqual({
      state: 'SOON',
      daysDiff: 2,
      label: 'In 2 days',
    });
    expect(getPickupUrgency({ ...base, pickupDate: '2026-12-20' }, '2026-12-08')).toEqual({
      state: 'SCHEDULED',
      daysDiff: 12,
      label: 'In 12 days',
    });
    expect(
      getPickupUrgency({ ...base, pickupStatus: 'PICKED_UP', pickedUpAt: '2026-12-08' }, '2026-12-08').state
    ).toBe('PICKED_UP');
  });

  it('exports and restores backup JSON cleanly and rejects invalid files', () => {
    const rec = createEmptyRecord();
    rec.clientName = 'Njeri Kamau';
    rec.pickupDate = '2026-12-18';
    rec.clothType = 'Kitenge Dress';
    rec.materialType = 'Ankara / Kitenge';
    rec.upperBody.bust = '88';
    rec.lowerBody.fullHip = '98';
    rec.inspoPhotos = [
      { id: 'img1', name: 'inspo.jpg', dataUrl: 'data:image/jpeg;base64,abc', addedAt: '2026-12-08T10:00:00Z' },
    ];

    const json = exportAtelierBackup([rec]);
    const restored = parseAtelierBackup(json);

    expect(restored).toHaveLength(1);
    expect(restored[0].clientName).toBe('Njeri Kamau');
    expect(restored[0].upperBody.bust).toBe('88');
    expect(restored[0].lowerBody.fullHip).toBe('98');
    expect(restored[0].inspoPhotos).toHaveLength(1);

    expect(() => parseAtelierBackup('{"app":"other","records":[]}')).toThrow();
  });
});
