export interface ApiClientConfig {
  baseUrl: string;
  getToken: () => string | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function createApiClient(config: ApiClientConfig) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = config.getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${config.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, body.error || `Request failed (${res.status})`, body.details);
    }
    return body as T;
  }

  return {
    login: (identifier: string, password: string) =>
      request<{ token: string; user: { id: string; name: string; identifier: string; roles: string[]; permissions: string[] } }>(
        '/auth/login',
        { method: 'POST', body: JSON.stringify({ identifier, password }) }
      ),
    me: () =>
      request<{ user: { id: string; name: string; identifier: string; roles: string[]; permissions: string[] } }>(
        '/auth/me'
      ),
    listUsers: () => request<{ users: unknown[] }>('/users'),
    listRoles: () => request<{ roles: unknown[] }>('/roles'),
    createUser: (payload: unknown) =>
      request<{ user: unknown }>('/users', { method: 'POST', body: JSON.stringify(payload) }),
    listCustomers: (q?: string) =>
      request<{ customers: unknown[] }>(`/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    createCustomer: (payload: unknown) =>
      request<{ customer: unknown }>('/customers', { method: 'POST', body: JSON.stringify(payload) }),
    listOrders: () => request<{ orders: unknown[] }>('/orders'),
    createOrder: (payload: unknown) =>
      request<{ order: unknown }>('/orders', { method: 'POST', body: JSON.stringify(payload) }),
    getOrderPayments: (orderId: string) =>
      request<{
        orderId: string;
        totalAmount: number;
        totalPaid: number;
        balance: number;
        payments: Array<{
          id: string;
          amount: string | number;
          method: string;
          reference: string | null;
          paidAt: string;
        }>;
      }>(`/orders/${orderId}/payments`),
    recordPayment: (orderId: string, payload: unknown) =>
      request<{ payment: unknown }>(`/orders/${orderId}/payments`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listTasks: (mine = false) =>
      request<{ tasks: unknown[] }>(`/tasks${mine ? '?mine=true' : ''}`),
    createTask: (payload: unknown) =>
      request<{ task: unknown }>('/tasks', { method: 'POST', body: JSON.stringify(payload) }),
    updateTask: (id: string, payload: unknown) =>
      request<{ task: unknown }>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    getCalendar: (from?: string, to?: string) => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      return request<{ from: string; to: string; events: unknown[] }>(`/calendar${qs ? `?${qs}` : ''}`);
    },
    submitQualityCheck: (garmentId: string, payload: unknown) =>
      request<{ check: unknown; garment: unknown }>(`/garments/${garmentId}/quality-checks`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    collectGarmentAtWorkshop: (garmentId: string) =>
      request<{ garment: unknown }>(`/garments/${garmentId}/collect`, { method: 'POST' }),
    getReportsSummary: () =>
      request<{
        summary: {
          totalOrders: number;
          activeOrders: number;
          overdueOrders: number;
          completedGarments: number;
          totalOrderValue: number;
          totalCollected: number;
          outstandingBalance: number;
          workerCompletions: Array<{ workerId: string; workerName: string; completedTasks: number }>;
        };
      }>('/reports/summary'),
    listAllDeliveries: () => request<{ deliveries: unknown[] }>('/deliveries'),
    listAssignedDeliveries: () => request<{ deliveries: unknown[] }>('/deliveries/assigned'),
    createDelivery: (payload: unknown) =>
      request<{ delivery: unknown }>('/deliveries', { method: 'POST', body: JSON.stringify(payload) }),
    collectDelivery: (id: string) =>
      request<{ delivery: unknown }>(`/deliveries/${id}/collect`, { method: 'POST' }),
    startDelivery: (id: string) =>
      request<{ delivery: unknown }>(`/deliveries/${id}/start`, { method: 'POST' }),
    completeDelivery: (id: string, payload: unknown) =>
      request<{ delivery: unknown }>(`/deliveries/${id}/complete`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    pushSync: (payload: unknown) =>
      request<{ results: unknown[] }>('/sync/push', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    pullSync: (since?: string) =>
      request<{ serverTime: string; changes: unknown }>(
        `/sync/changes${since ? `?since=${encodeURIComponent(since)}` : ''}`
      ),
  };
}

