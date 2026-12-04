export type Tab = 'orders' | 'deliveries' | 'payments' | 'calendar' | 'customers' | 'staff' | 'reports';

export interface UserDto {
  id: string;
  name: string;
  identifier: string;
  active: boolean;
  roles: Array<{ id: string; name: string }>;
  overrides?: Array<{ permissionKey: string; effect: 'grant' | 'deny' }>;
}

export interface RoleDto {
  id: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  permissions: string[];
}

export interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  notes?: string | null;
  version?: number;
}

export interface MeasurementProfileDto {
  id: string;
  customerId: string;
  garmentType: string;
  units: 'cm' | 'in';
  measurements: Record<string, string | number>;
  version: number;
  createdAt: string;
}

export interface OrderDto {
  id: string;
  customerId?: string;
  status: string;
  customerDeadline: string;
  totalAmount?: string | number;
  notes?: string | null;
  version?: number;
  customer: { id: string; name: string; phone: string };
  garments: Array<{
    id: string;
    garmentType: string;
    quantity: number;
    designNotes?: string | null;
    productionStatus: string;
    qualityStatus: string;
    fulfilmentMethod?: string;
    fulfilmentStatus: string;
    version?: number;
  }>;
}

export interface CalendarEventDto {
  id: string;
  type: 'CUSTOMER_DEADLINE' | 'TASK_DEADLINE';
  date: string;
  title: string;
  assignee?: string;
  status: string;
  overdue: boolean;
}

export interface PaymentSummaryDto {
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
}

export interface DeliveryDto {
  id: string;
  assignedToId: string;
  status: string;
  scheduledAt: string | null;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryNotes: string | null;
  recipientName: string | null;
  items: Array<{
    id: string;
    garmentId: string;
    garmentType: string;
    quantity: number;
  }>;
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  user?: { id: string; name: string; identifier: string } | null;
}

export interface AttachmentDto {
  id: string;
  entityType: string;
  entityId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export function friendlyStatus(status: string): string {
  const map: Record<string, string> = {
    PENDING: 'Waiting to start',
    IN_PROGRESS: 'Being sewn',
    COMPLETED: 'Finished',
    REWORK: 'Needs fixing',
    PASSED: 'Approved',
    FAILED: 'Did not pass',
    NOT_READY: 'Not ready',
    READY: 'Ready for customer',
    DISPATCHED: 'Sent for delivery',
    TODO: 'Waiting to start',
    PAUSED: 'Paused',
    PROBLEM: 'Has a problem',
    ACTIVE: 'In progress',
    CANCELLED: 'Cancelled',
    ASSIGNED: 'Assigned to rider',
    COLLECTED: 'Picked up by rider',
    OUT_FOR_DELIVERY: 'On the way',
    DELIVERED: 'Delivered',
  };
  return map[status] || status;
}

export function parseMeasurementsText(text: string): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const part of text.split(',')) {
    const [k, v] = part.split(':').map((s) => s.trim());
    if (!k || !v) continue;
    const num = Number(v);
    out[k] = Number.isNaN(num) ? v : num;
  }
  return out;
}

export function formatMeasurementsText(measurements: Record<string, string | number>): string {
  return Object.entries(measurements)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
}

