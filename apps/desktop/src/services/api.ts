import { createApiClient } from '@workshop/api-client';

const TOKEN_KEY = 'sbg_desktop_token';
const REFRESH_KEY = 'sbg_desktop_refresh_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setStoredRefreshToken(token: string | null) {
  if (token) localStorage.setItem(REFRESH_KEY, token);
  else localStorage.removeItem(REFRESH_KEY);
}

const configuredApiUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL;
const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);

export const API_BASE_URL = configuredApiUrl ||
  (isLocalHost ? '/api/v1' : 'https://gathoni-workshop-api.onrender.com/api/v1');

export const SOCKET_BASE_URL =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SOCKET_URL ||
  (isLocalHost ? undefined : 'https://gathoni-workshop-api.onrender.com');

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  getToken: getStoredToken,
});

export interface OutboxOp {
  operationId: string;
  entityType: 'customer' | 'order' | 'task' | 'payment' | 'garment' | 'measurementProfile' | 'qualityCheck' | 'delivery';
  entityId: string;
  operation: 'CREATE' | 'UPDATE';
  payload: Record<string, unknown>;
  expectedVersion?: number;
  status: string;
  retryCount: number;
  createdAt: string;
  lastAttemptAt?: string | null;
  errorMessage?: string | null;
}

declare global {
  interface Window {
    workshopDesktop?: {
      getDeviceId: () => Promise<string>;
      createCustomerOffline: (payload: { name: string; phone: string; notes?: string }) => Promise<{
        customer: { id: string; name: string; phone: string; notes: string | null };
        operationId: string;
      }>;
      updateCustomerOffline: (payload: {
        id: string;
        name?: string;
        phone?: string;
        notes?: string | null;
        expectedVersion?: number;
      }) => Promise<{ operationId: string }>;
      createOrderOffline: (payload: {
        customerId: string;
        customerDeadline: string;
        totalAmount: number;
        notes?: string;
        garments: unknown[];
      }) => Promise<{ order: unknown; operationId: string }>;
      updateOrderOffline: (payload: {
        id: string;
        status?: string;
        customerDeadline?: string;
        totalAmount?: number;
        notes?: string | null;
        expectedVersion?: number;
      }) => Promise<{ operationId: string }>;
      createTaskOffline: (payload: {
        garmentId: string;
        assignedTo?: string | null;
        title: string;
        internalDeadline?: string | null;
      }) => Promise<{ task: unknown; operationId: string }>;
      updateTaskOffline: (payload: {
        id: string;
        status?: string;
        assignedTo?: string | null;
        notes?: string;
        expectedVersion?: number;
      }) => Promise<{ operationId: string }>;
      recordPaymentOffline: (payload: {
        orderId: string;
        amount: number;
        method: string;
        reference?: string;
        paidAt?: string;
      }) => Promise<{ payment: unknown; operationId: string }>;
      listLocalCustomers: () => Promise<Array<{ id: string; name: string; phone: string; notes?: string; version?: number }>>;
      listLocalOrders: () => Promise<unknown[]>;
      listLocalTasks: () => Promise<unknown[]>;
      listLocalPayments: (orderId?: string) => Promise<unknown[]>;
      listPendingOutbox: () => Promise<OutboxOp[]>;
      listConflictOutbox: () => Promise<OutboxOp[]>;
      markOperationsSynced: (operationIds: string[]) => Promise<{ ok: boolean }>;
      markOperationsFailed: (items: Array<{ operationId: string; status: 'CONFLICT' | 'REJECTED'; errorMessage?: string }>) => Promise<{ ok: boolean }>;
      dismissOutboxOperation: (operationId: string) => Promise<{ ok: boolean }>;
      retryOutboxOperation: (operationId: string) => Promise<{ ok: boolean }>;
      markOperationsAttempted: (operationIds: string[], errorMessage?: string) => Promise<{ ok: boolean }>;
      getLastSyncedAt: () => Promise<string | null>;
      applyRemoteChanges: (payload: { serverTime: string; changes: unknown }) => Promise<{ ok: boolean }>;
    };
  }
}
