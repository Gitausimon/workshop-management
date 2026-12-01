/**
 * Role-Based Access Control (RBAC) permission keys and default role definitions.
 * Enforced on every backend API request.
 */

export const PERMISSIONS = {
  // User & Role Management
  USERS_READ: 'users:read',
  USERS_MANAGE: 'users:manage',
  ROLES_MANAGE: 'roles:manage',
  AUDIT_READ: 'audit:read',

  // Customers & Measurements
  CUSTOMERS_READ: 'customers:read',
  CUSTOMERS_WRITE: 'customers:write',
  MEASUREMENTS_READ: 'measurements:read',
  MEASUREMENTS_WRITE: 'measurements:write',

  // Orders & Garments
  ORDERS_READ: 'orders:read',
  ORDERS_CREATE: 'orders:create',
  ORDERS_UPDATE: 'orders:update',

  // Production Tasks
  TASKS_QUEUE_READ: 'tasks:queue:read',
  TASKS_ASSIGNED_READ: 'tasks:assigned:read',
  TASKS_CREATE: 'tasks:create',
  TASKS_ASSIGN: 'tasks:assign',
  TASKS_UPDATE_PROGRESS: 'tasks:update_progress',

  // Quality Control
  QUALITY_CHECK: 'quality:check',

  // Deliveries
  DELIVERIES_MANAGE: 'deliveries:manage',
  DELIVERIES_ASSIGNED_READ: 'deliveries:assigned:read',
  DELIVERIES_UPDATE_STATUS: 'deliveries:update_status',

  // Payments
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_RECORD: 'payments:record',

  // Sync
  SYNC_DESKTOP: 'sync:desktop',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSION_KEYS: PermissionKey[] = Object.values(PERMISSIONS);

export const SYSTEM_ROLES = {
  ADMIN: 'Administrator',
  TAILOR: 'Tailor',
  DELIVERY: 'Delivery',
} as const;

export const DEFAULT_ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {
  [SYSTEM_ROLES.ADMIN]: ALL_PERMISSION_KEYS,
  [SYSTEM_ROLES.TAILOR]: [
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_WRITE,
    PERMISSIONS.MEASUREMENTS_READ,
    PERMISSIONS.MEASUREMENTS_WRITE,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.ORDERS_CREATE,
    PERMISSIONS.TASKS_QUEUE_READ,
    PERMISSIONS.TASKS_ASSIGNED_READ,
    PERMISSIONS.TASKS_UPDATE_PROGRESS,
  ],
  [SYSTEM_ROLES.DELIVERY]: [
    PERMISSIONS.DELIVERIES_ASSIGNED_READ,
    PERMISSIONS.DELIVERIES_UPDATE_STATUS,
  ],
};

