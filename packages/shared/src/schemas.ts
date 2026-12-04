import { z } from 'zod';

export const uuidSchema = z.string().uuid();

// --- Auth ---
export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or phone is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

// --- Users & Roles ---
export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  identifier: z.string().trim().min(3).max(120),
  password: z.string().min(6).max(128),
  roleIds: z.array(uuidSchema).min(1),
  active: z.boolean().optional().default(true),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
  roleIds: z.array(uuidSchema).optional(),
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(255).optional(),
  permissionKeys: z.array(z.string()).default([]),
});

export const updateRoleSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(255).nullable().optional(),
  permissionKeys: z.array(z.string()).optional(),
});

export const permissionOverrideSchema = z.object({
  permissionKey: z.string().min(1),
  effect: z.enum(['grant', 'deny']),
});

// --- Customers & Measurements ---
export const measurementUnitSchema = z.enum(['cm', 'in']);

export const createCustomerSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(30),
  notes: z.string().max(2000).optional(),
});

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  notes: z.string().max(2000).nullable().optional(),
  version: z.number().int().positive().optional(),
});

export const createMeasurementProfileSchema = z.object({
  id: uuidSchema.optional(),
  garmentType: z.string().trim().min(2).max(80),
  units: measurementUnitSchema.default('cm'),
  measurements: z.record(z.string(), z.union([z.number(), z.string()])),
});

export const updateMeasurementProfileSchema = z.object({
  garmentType: z.string().trim().min(2).max(80).optional(),
  units: measurementUnitSchema.optional(),
  measurements: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  version: z.number().int().positive().optional(),
});

// --- Orders & Garments ---
export const orderStatusSchema = z.enum([
  'ACTIVE',
  'COMPLETED',
  'CANCELLED',
]);

export const productionStatusSchema = z.enum([
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'REWORK',
]);

export const qualityStatusSchema = z.enum([
  'PENDING',
  'PASSED',
  'FAILED',
]);

export const fulfilmentMethodSchema = z.enum([
  'COLLECTION',
  'DELIVERY',
]);

export const fulfilmentStatusSchema = z.enum([
  'NOT_READY',
  'READY',
  'DISPATCHED',
  'COMPLETED',
]);

export const createGarmentInputSchema = z.object({
  id: uuidSchema.optional(),
  garmentType: z.string().trim().min(2).max(80),
  quantity: z.number().int().min(1).default(1),
  designNotes: z.string().max(2000).optional(),
  fulfilmentMethod: fulfilmentMethodSchema.default('DELIVERY'),
  measurementSnapshot: z.object({
    units: measurementUnitSchema.default('cm'),
    measurements: z.record(z.string(), z.union([z.number(), z.string()])),
    sourceProfileVersion: z.number().int().positive().optional(),
  }),
});

export const createOrderSchema = z.object({
  id: uuidSchema.optional(),
  customerId: uuidSchema,
  customerDeadline: z.string().datetime(),
  totalAmount: z.number().nonnegative(),
  notes: z.string().max(2000).optional(),
  garments: z.array(createGarmentInputSchema).min(1),
});

export const updateOrderSchema = z.object({
  status: orderStatusSchema.optional(),
  customerDeadline: z.string().datetime().optional(),
  totalAmount: z.number().nonnegative().optional(),
  notes: z.string().max(2000).nullable().optional(),
  version: z.number().int().positive().optional(),
});

export const updateGarmentSchema = z.object({
  garmentType: z.string().trim().min(2).max(80).optional(),
  quantity: z.number().int().min(1).optional(),
  designNotes: z.string().max(2000).nullable().optional(),
  fulfilmentMethod: fulfilmentMethodSchema.optional(),
  version: z.number().int().positive().optional(),
});

// --- Tasks ---
export const taskStatusSchema = z.enum([
  'TODO',
  'IN_PROGRESS',
  'PAUSED',
  'PROBLEM',
  'COMPLETED',
]);

export const createTaskSchema = z.object({
  id: uuidSchema.optional(),
  garmentId: uuidSchema,
  assignedTo: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(160),
  internalDeadline: z.string().datetime().nullable().optional(),
});

export const updateTaskSchema = z.object({
  status: taskStatusSchema.optional(),
  assignedTo: uuidSchema.nullable().optional(),
  notes: z.string().max(1000).optional(),
  internalDeadline: z.string().datetime().nullable().optional(),
  version: z.number().int().positive().optional(),
});

// --- Quality Control ---
export const createQualityCheckSchema = z.object({
  result: z.enum(['PASSED', 'FAILED']),
  notes: z.string().max(2000).optional(),
});

// --- Deliveries ---
export const deliveryStatusSchema = z.enum([
  'ASSIGNED',
  'COLLECTED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
]);

export const createDeliverySchema = z.object({
  id: uuidSchema.optional(),
  assignedTo: uuidSchema,
  scheduledAt: z.string().datetime().nullable().optional(),
  customerNameSnapshot: z.string().trim().min(2).max(120),
  customerPhoneSnapshot: z.string().trim().min(5).max(30),
  deliveryAddress: z.string().trim().min(3).max(500),
  deliveryNotes: z.string().max(1000).optional(),
  items: z.array(
    z.object({
      garmentId: uuidSchema,
      quantity: z.number().int().min(1).default(1),
    })
  ).min(1),
});

export const completeDeliverySchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  notes: z.string().max(1000).optional(),
});

export const failDeliverySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const reassignDeliverySchema = z.object({
  assignedTo: uuidSchema,
  scheduledAt: z.string().datetime().nullable().optional(),
  deliveryAddress: z.string().trim().min(3).max(500).optional(),
  deliveryNotes: z.string().max(1000).nullable().optional(),
  version: z.number().int().positive().optional(),
});

// --- Attachments ---
export const attachmentEntityTypeSchema = z.enum(['garment', 'order', 'delivery']);

// --- Payments ---
export const paymentMethodSchema = z.enum(['CASH', 'MPESA', 'BANK_TRANSFER', 'ADJUSTMENT']);

export const createPaymentSchema = z.object({
  id: uuidSchema.optional(),
  amount: z.number(),
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional(),
  paidAt: z.string().datetime().optional(),
});

// --- Desktop Offline Sync ---
export const syncOperationSchema = z.object({
  operationId: uuidSchema,
  deviceId: z.string().trim().min(1).max(120),
  entityType: z.enum(['customer', 'order', 'task', 'payment']),
  entityId: uuidSchema,
  operation: z.enum(['CREATE', 'UPDATE']),
  payload: z.record(z.string(), z.unknown()),
  expectedVersion: z.number().int().positive().optional(),
  createdAt: z.string().datetime(),
});

export const syncPushSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  operations: z.array(syncOperationSchema).min(1).max(100),
});

