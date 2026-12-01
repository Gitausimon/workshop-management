import { createApiClient } from '@workshop/api-client';

const TOKEN_KEY = 'sbg_desktop_token';

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export const api = createApiClient({
  baseUrl: '/api/v1',
  getToken: getStoredToken,
});

declare global {
  interface Window {
    workshopDesktop?: {
      getDeviceId: () => Promise<string>;
      createCustomerOffline: (payload: { name: string; phone: string; notes?: string }) => Promise<{
        customer: { id: string; name: string; phone: string; notes: string | null };
        operationId: string;
      }>;
      listLocalCustomers: () => Promise<Array<{ id: string; name: string; phone: string }>>;
      listPendingOutbox: () => Promise<
        Array<{
          operationId: string;
          entityType: 'customer' | 'order' | 'task' | 'payment';
          entityId: string;
          operation: 'CREATE' | 'UPDATE';
          payload: Record<string, unknown>;
          createdAt: string;
        }>
      >;
      markOperationsSynced: (operationIds: string[]) => Promise<{ ok: boolean }>;
    };
  }
}

