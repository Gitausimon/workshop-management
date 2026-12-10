import {
  api,
  getStoredRefreshToken,
  getStoredToken,
  setStoredRefreshToken,
  setStoredToken,
} from '../services/api.js';
import type { AtelierRecord } from './types.js';

const SYNCED_IDS_KEY = 'sbg_atelier_synced_record_ids_v1';

export interface CloudUser {
  id: string;
  name: string;
  roles: string[];
}

function getSyncedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SYNCED_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSyncedIds(ids: Set<string>) {
  try {
    localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore storage quota errors
  }
}

export async function restoreCloudSession(): Promise<CloudUser | null> {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const res = await api.me();
    return res.user;
  } catch {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) {
      setStoredToken(null);
      return null;
    }
    try {
      const refreshed = await api.refresh(refreshToken);
      setStoredToken(refreshed.token);
      setStoredRefreshToken(refreshed.refreshToken);
      return refreshed.user;
    } catch {
      setStoredToken(null);
      setStoredRefreshToken(null);
      return null;
    }
  }
}

export async function signInCloud(identifier: string, password: string): Promise<CloudUser> {
  const res = await api.login(identifier.trim(), password);
  setStoredToken(res.token);
  setStoredRefreshToken(res.refreshToken);
  return res.user;
}

export function signOutCloud() {
  setStoredToken(null);
  setStoredRefreshToken(null);
}

export async function syncRecordsToCloud(records: AtelierRecord[]): Promise<{ synced: number; total: number }> {
  const syncedIds = getSyncedIds();
  const unsynced = records.filter((r) => !syncedIds.has(r.id));
  if (unsynced.length === 0) {
    return { synced: 0, total: records.length };
  }

  let existingCustomers: Array<{ id: string; name: string; phone: string }> = [];
  try {
    const res = await api.listCustomers();
    existingCustomers = (res.customers || []) as Array<{ id: string; name: string; phone: string }>;
  } catch {
    existingCustomers = [];
  }

  let synced = 0;
  for (const record of unsynced) {
    const phone = record.clientPhone.trim() || '0000000000';
    let customer = existingCustomers.find(
      (c) => c.phone === phone || c.name.toLowerCase() === record.clientName.trim().toLowerCase()
    );

    if (!customer) {
      const created = await api.createCustomer({
        name: record.clientName.trim() || 'Atelier Client',
        phone,
        notes: record.notes || undefined,
      });
      customer = created.customer as { id: string; name: string; phone: string };
      existingCustomers.push(customer);
    }

    await api.createOrder({
      customerId: customer.id,
      dueDate: record.pickupDate,
      totalAmount: Number(record.totalAmount) || 0,
      depositAmount: Number(record.expectedDeposit) || 0,
      notes: [record.clothType, record.materialType, record.materialDetails, record.notes]
        .filter(Boolean)
        .join(' · ') || undefined,
      garments: [
        {
          title: record.clothType.trim() || 'Bespoke Garment',
          category: record.materialType.trim() || 'Custom',
          notes: record.materialDetails || undefined,
        },
      ],
    });

    syncedIds.add(record.id);
    synced += 1;
  }

  saveSyncedIds(syncedIds);
  return { synced, total: records.length };
}
