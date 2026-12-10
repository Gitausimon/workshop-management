import type {
  AtelierRecord,
  LowerBodyMeasurements,
  PaymentEntry,
  PaymentSummary,
  UpperBodyMeasurements,
} from './types.js';

const DB_NAME = 'sbg_atelier_desktop_v1';
const DB_VERSION = 1;
const STORE_NAME = 'client_records';
const FALLBACK_KEY = 'sbg_atelier_desktop_records_v1';

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyUpperBody(): UpperBodyMeasurements {
  return {
    bust: '',
    underbust: '',
    waist: '',
    shoulderWidth: '',
    acrossBack: '',
    acrossChest: '',
    bustPoint: '',
    neck: '',
    armhole: '',
    sleeveLength: '',
    bicep: '',
    wrist: '',
    bodiceLength: '',
    backLength: '',
  };
}

export function createEmptyLowerBody(): LowerBodyMeasurements {
  return {
    highHip: '',
    fullHip: '',
    waistToHip: '',
    thigh: '',
    knee: '',
    calf: '',
    ankle: '',
    inseam: '',
    outseam: '',
    crotchRise: '',
    skirtDressLength: '',
  };
}

export function createEmptyRecord(): AtelierRecord {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    clientName: '',
    clientPhone: '',
    pickupDate: addDaysIsoDate(7),
    pickupStatus: 'IN_PROGRESS',
    pickedUpAt: null,
    clothType: '',
    materialType: '',
    materialDetails: '',
    inspoPhotos: [],
    measurementUnit: 'cm',
    upperBody: createEmptyUpperBody(),
    lowerBody: createEmptyLowerBody(),
    customUpper: [],
    customLower: [],
    totalAmount: 0,
    expectedDeposit: 0,
    depositPaid: false,
    depositPaidAt: null,
    payments: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

export function computePaymentSummary(record: AtelierRecord): PaymentSummary {
  const totalAmount = Math.max(0, Number(record.totalAmount) || 0);
  const expectedDeposit = Math.max(0, Number(record.expectedDeposit) || 0);
  const totalPaid = record.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const balance = Math.max(0, totalAmount - totalPaid);
  const progressPercent =
    totalAmount > 0 ? Math.min(100, Math.round((totalPaid / totalAmount) * 100)) : totalPaid > 0 ? 100 : 0;

  const depositPayment = [...record.payments]
    .filter((p) => p.kind === 'DEPOSIT')
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))[0];

  const depositPaid = Boolean(record.depositPaid || depositPayment);
  const depositPaidAt = record.depositPaidAt || depositPayment?.paidAt || null;

  return {
    totalAmount,
    expectedDeposit,
    totalPaid,
    balance,
    progressPercent,
    depositPaid,
    depositPaidAt,
  };
}

export function syncDepositFields(record: AtelierRecord): AtelierRecord {
  const depositPayment = [...record.payments]
    .filter((p) => p.kind === 'DEPOSIT')
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))[0];

  if (depositPayment) {
    return {
      ...record,
      depositPaid: true,
      depositPaidAt: record.depositPaidAt || depositPayment.paidAt,
    };
  }
  return record;
}

export type PickupUrgency = 'PICKED_UP' | 'OVERDUE' | 'TODAY' | 'SOON' | 'SCHEDULED';

export function getPickupUrgency(record: AtelierRecord, referenceDate = todayIsoDate()): {
  state: PickupUrgency;
  daysDiff: number;
  label: string;
} {
  if (record.pickupStatus === 'PICKED_UP') {
    return {
      state: 'PICKED_UP',
      daysDiff: 0,
      label: record.pickedUpAt ? `Picked up ${formatDisplayDate(record.pickedUpAt)}` : 'Picked up',
    };
  }

  if (!record.pickupDate) {
    return { state: 'SCHEDULED', daysDiff: 999, label: 'No pickup date set' };
  }

  const ref = new Date(`${referenceDate}T00:00:00`);
  const target = new Date(`${record.pickupDate}T00:00:00`);
  const daysDiff = Math.round((target.getTime() - ref.getTime()) / 86_400_000);

  if (daysDiff < 0) {
    const overdueDays = Math.abs(daysDiff);
    return {
      state: 'OVERDUE',
      daysDiff,
      label: overdueDays === 1 ? '1 day overdue' : `${overdueDays} days overdue`,
    };
  }
  if (daysDiff === 0) {
    return { state: 'TODAY', daysDiff: 0, label: 'Pickup today' };
  }
  if (daysDiff <= 3) {
    return {
      state: 'SOON',
      daysDiff,
      label: daysDiff === 1 ? 'Pickup tomorrow' : `In ${daysDiff} days`,
    };
  }
  return {
    state: 'SCHEDULED',
    daysDiff,
    label: `In ${daysDiff} days`,
  };
}

export function formatDisplayDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatKes(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString('en-US')}`;
}

export function countFilledMeasurements(record: AtelierRecord): {
  upperCount: number;
  lowerCount: number;
} {
  const upperStd = Object.values(record.upperBody).filter((v) => v.trim() !== '').length;
  const upperCustom = record.customUpper.filter((c) => c.label.trim() && c.value.trim()).length;
  const lowerStd = Object.values(record.lowerBody).filter((v) => v.trim() !== '').length;
  const lowerCustom = record.customLower.filter((c) => c.label.trim() && c.value.trim()).length;
  return {
    upperCount: upperStd + upperCustom,
    lowerCount: lowerStd + lowerCustom,
  };
}

export async function compressInspoImage(file: File, maxDimension = 1400): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') return rawDataUrl;

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      try {
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local desktop database'));
  });
}

export async function loadAllRecords(): Promise<AtelierRecord[]> {
  if (!hasIndexedDb()) {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      return raw ? (JSON.parse(raw) as AtelierRecord[]) : [];
    } catch {
      return [];
    }
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as AtelierRecord[]) || [];
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(rows);
    };
    req.onerror = () => reject(req.error || new Error('Failed to load records'));
  });
}

export async function saveRecord(record: AtelierRecord): Promise<AtelierRecord> {
  const normalized = syncDepositFields({
    ...record,
    updatedAt: new Date().toISOString(),
  });

  if (!hasIndexedDb()) {
    const existing = await loadAllRecords();
    const idx = existing.findIndex((r) => r.id === normalized.id);
    if (idx >= 0) existing[idx] = normalized;
    else existing.unshift(normalized);
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(existing));
    return normalized;
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(normalized);
    tx.oncomplete = () => resolve(normalized);
    tx.onerror = () => reject(tx.error || new Error('Failed to save record'));
  });
}

export async function deleteRecord(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    const existing = await loadAllRecords();
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(existing.filter((r) => r.id !== id)));
    return;
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to delete record'));
  });
}

export async function replaceAllRecords(records: AtelierRecord[]): Promise<void> {
  if (!hasIndexedDb()) {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(records));
    return;
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const r of records) {
      store.put(syncDepositFields(r));
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to restore backup'));
  });
}

export interface AtelierBackupPayload {
  app: 'styles-by-gathoni-desktop';
  version: 1;
  exportedAt: string;
  records: AtelierRecord[];
}

export function exportAtelierBackup(records: AtelierRecord[]): string {
  const payload: AtelierBackupPayload = {
    app: 'styles-by-gathoni-desktop',
    version: 1,
    exportedAt: new Date().toISOString(),
    records,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAtelierBackup(jsonText: string): AtelierRecord[] {
  const parsed = JSON.parse(jsonText) as Partial<AtelierBackupPayload> | AtelierRecord[];
  const rawRecords = Array.isArray(parsed)
    ? parsed
    : parsed && parsed.app === 'styles-by-gathoni-desktop' && Array.isArray(parsed.records)
      ? parsed.records
      : null;

  if (!rawRecords) {
    throw new Error('This file is not a valid Styles by Gathoni desktop backup.');
  }

  return rawRecords.map((r) => {
    const base = createEmptyRecord();
    return syncDepositFields({
      ...base,
      ...r,
      id: typeof r.id === 'string' && r.id ? r.id : generateId(),
      clientName: String(r.clientName || 'Unnamed Client'),
      upperBody: { ...base.upperBody, ...(r.upperBody || {}) },
      lowerBody: { ...base.lowerBody, ...(r.lowerBody || {}) },
      customUpper: Array.isArray(r.customUpper) ? r.customUpper : [],
      customLower: Array.isArray(r.customLower) ? r.customLower : [],
      inspoPhotos: Array.isArray(r.inspoPhotos) ? r.inspoPhotos : [],
      payments: Array.isArray(r.payments) ? (r.payments as PaymentEntry[]) : [],
    });
  });
}
