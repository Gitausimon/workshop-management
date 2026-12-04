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
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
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
    // Auth
    login: (identifier: string, password: string) =>
      request<{
        token: string;
        refreshToken: string;
        user: { id: string; name: string; identifier: string; roles: string[]; permissions: string[] };
      }>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }),
    logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
    me: () =>
      request<{
        user: { id: string; name: string; identifier: string; roles: string[]; permissions: string[] };
      }>('/auth/me'),
    refresh: (refreshToken: string) =>
      request<{
        token: string;
        refreshToken: string;
        user: { id: string; name: string; identifier: string; roles: string[]; permissions: string[] };
      }>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) }),

    // Users, Roles & Audit
    listUsers: () => request<{ users: unknown[] }>('/users'),
    createUser: (payload: unknown) =>
      request<{ user: unknown }>('/users', { method: 'POST', body: JSON.stringify(payload) }),
    updateUser: (id: string, payload: unknown) =>
      request<{ user: unknown }>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    setPermissionOverride: (userId: string, payload: { permissionKey: string; effect: 'grant' | 'deny' }) =>
      request<{ ok: boolean }>(`/users/${userId}/overrides`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    removePermissionOverride: (userId: string, permissionKey: string) =>
      request<{ ok: boolean }>(`/users/${userId}/overrides/${encodeURIComponent(permissionKey)}`, {
        method: 'DELETE',
      }),
    listRoles: () => request<{ roles: unknown[] }>('/roles'),
    createRole: (payload: unknown) =>
      request<{ role: unknown }>('/roles', { method: 'POST', body: JSON.stringify(payload) }),
    updateRole: (id: string, payload: unknown) =>
      request<{ role: unknown }>(`/roles/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    deleteRole: (id: string) =>
      request<{ ok: boolean }>(`/roles/${id}`, { method: 'DELETE' }),
    listAuditLogs: () => request<{ logs: unknown[] }>('/audit-logs'),

    // Customers & Measurements
    listCustomers: (q?: string) =>
      request<{ customers: unknown[] }>(`/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    getCustomer: (id: string) => request<{ customer: unknown }>(`/customers/${id}`),
    createCustomer: (payload: unknown) =>
      request<{ customer: unknown }>('/customers', { method: 'POST', body: JSON.stringify(payload) }),
    updateCustomer: (id: string, payload: unknown) =>
      request<{ customer: unknown }>(`/customers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listCustomerMeasurements: (customerId: string) =>
      request<{ measurements: unknown[] }>(`/customers/${customerId}/measurements`),
    createMeasurementProfile: (customerId: string, payload: unknown) =>
      request<{ measurementProfile: unknown }>(`/customers/${customerId}/measurements`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateMeasurementProfile: (id: string, payload: unknown) =>
      request<{ measurementProfile: unknown }>(`/customers/measurements/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteMeasurementProfile: (id: string) =>
      request<{ ok: boolean }>(`/customers/measurements/${id}`, { method: 'DELETE' }),

    // Orders, Garments & Payments
    listOrders: () => request<{ orders: unknown[] }>('/orders'),
    getOrder: (id: string) => request<{ order: unknown }>(`/orders/${id}`),
    createOrder: (payload: unknown) =>
      request<{ order: unknown }>('/orders', { method: 'POST', body: JSON.stringify(payload) }),
    updateOrder: (id: string, payload: unknown) =>
      request<{ order: unknown }>(`/orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    addOrderGarment: (orderId: string, payload: unknown) =>
      request<{ garment: unknown }>(`/orders/${orderId}/garments`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getGarment: (id: string) => request<{ garment: unknown }>(`/garments/${id}`),
    updateGarment: (id: string, payload: unknown) =>
      request<{ garment: unknown }>(`/garments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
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

    // Tasks
    listTasks: (mine = false) =>
      request<{ tasks: unknown[] }>(`/tasks${mine ? '?mine=true' : ''}`),
    createTask: (payload: unknown) =>
      request<{ task: unknown }>('/tasks', { method: 'POST', body: JSON.stringify(payload) }),
    updateTask: (id: string, payload: unknown) =>
      request<{ task: unknown }>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    getTaskEvents: (taskId: string) => request<{ events: unknown[] }>(`/tasks/${taskId}/events`),

    // Calendar & Reports
    getCalendar: (from?: string, to?: string) => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      return request<{ from: string; to: string; events: unknown[] }>(`/calendar${qs ? `?${qs}` : ''}`);
    },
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

    // Quality Control & Workshop Collection
    submitQualityCheck: (garmentId: string, payload: unknown) =>
      request<{ check: unknown; garment: unknown }>(`/garments/${garmentId}/quality-checks`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    collectGarmentAtWorkshop: (garmentId: string) =>
      request<{ garment: unknown }>(`/garments/${garmentId}/collect`, { method: 'POST' }),

    // Deliveries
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
    failDelivery: (id: string, payload: { reason: string }) =>
      request<{ delivery: unknown }>(`/deliveries/${id}/failed`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    reassignDelivery: (id: string, payload: unknown) =>
      request<{ delivery: unknown }>(`/deliveries/${id}/reassign`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getDeliveryEvents: (id: string) => request<{ events: unknown[] }>(`/deliveries/${id}/events`),

    // Notifications
    listNotifications: (unreadOnly = false) =>
      request<{ notifications: unknown[]; unreadCount: number }>(
        `/notifications${unreadOnly ? '?unread=true' : ''}`
      ),
    markNotificationRead: (id: string) =>
      request<{ notification: unknown }>(`/notifications/${id}/read`, { method: 'POST' }),
    markAllNotificationsRead: () =>
      request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),

    // Attachments
    listAttachments: (entityType: 'garment' | 'order' | 'delivery', entityId: string) =>
      request<{ attachments: unknown[] }>(`/attachments/${entityType}/${entityId}`),
    uploadAttachment: (entityType: 'garment' | 'order' | 'delivery', entityId: string, file: File) => {
      const form = new FormData();
      form.append('file', file);
      return request<{ attachment: unknown }>(`/attachments/${entityType}/${entityId}`, {
        method: 'POST',
        body: form,
      });
    },
    fetchAttachmentBlobUrl: async (attachmentId: string): Promise<string> => {
      const token = config.getToken();
      const res = await fetch(`${config.baseUrl}/attachments/file/${attachmentId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new ApiError(res.status, 'Failed to fetch attachment');
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    },
    deleteAttachment: (attachmentId: string) =>
      request<{ ok: boolean }>(`/attachments/${attachmentId}`, { method: 'DELETE' }),

    // Desktop Offline Sync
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
