import { Router } from 'express';
import { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  createCustomerSchema,
  createOrderSchema,
  createPaymentSchema,
  createTaskSchema,
  syncPushSchema,
  updateCustomerSchema,
  updateOrderSchema,
  updateTaskSchema,
  updateGarmentSchema,
  updateMeasurementProfileSchema,
  createQualityCheckSchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';

export const syncRouter = Router();
syncRouter.use(requireAuth);

interface SyncResultItem {
  operationId: string;
  entityType: string;
  entityId: string;
  status: 'ACCEPTED' | 'DUPLICATE' | 'CONFLICT' | 'REJECTED';
  errorMessage?: string;
  serverRecord?: unknown;
}

// Idempotent outbox push from Electron desktop client
syncRouter.post(
  '/push',
  requirePermission(PERMISSIONS.SYNC_DESKTOP),
  validateBody(syncPushSchema),
  async (req, res) => {
    const { deviceId, operations } = req.body;
    const perms = req.authUser!.permissions;
    const results: SyncResultItem[] = [];

    for (const op of operations) {
      const existing = await prisma.syncOperation.findUnique({
        where: { operationId: op.operationId },
      });

      if (existing) {
        results.push({
          operationId: op.operationId,
          entityType: op.entityType,
          entityId: op.entityId,
          status: 'DUPLICATE',
        });
        continue;
      }

      const recordSync = async (
        tx: Prisma.TransactionClient,
        status: 'ACCEPTED' | 'CONFLICT' | 'REJECTED',
        errorMessage?: string
      ) => {
        await tx.syncOperation.create({
          data: {
            deviceId,
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status,
            errorMessage,
          },
        });
      };

      try {
        if (op.entityType === 'customer' && op.operation === 'CREATE') {
          if (!perms.has(PERMISSIONS.CUSTOMERS_WRITE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing customers:write permission',
            });
            continue;
          }
          const payload = createCustomerSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            await tx.customer.upsert({
              where: { id: op.entityId },
              update: {},
              create: {
                id: op.entityId,
                name: payload.name,
                phone: payload.phone,
                notes: payload.notes,
                createdById: req.authUser!.id,
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'customer' && op.operation === 'UPDATE') {
          if (!perms.has(PERMISSIONS.CUSTOMERS_WRITE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing customers:write permission',
            });
            continue;
          }
          const current = await prisma.customer.findUnique({ where: { id: op.entityId } });
          if (!current) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Customer not found',
            });
            continue;
          }
          if (op.expectedVersion && current.version !== op.expectedVersion) {
            await prisma.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'CONFLICT',
                errorMessage: `Version mismatch: expected ${op.expectedVersion}, server has ${current.version}`,
              },
            });
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'CONFLICT',
              errorMessage: `Version conflict (local v${op.expectedVersion}, server v${current.version})`,
              serverRecord: current,
            });
            continue;
          }

          const payload = updateCustomerSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            await tx.customer.update({
              where: { id: op.entityId },
              data: {
                ...(payload.name !== undefined ? { name: payload.name } : {}),
                ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
                ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
                version: { increment: 1 },
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'order' && op.operation === 'CREATE') {
          if (!perms.has(PERMISSIONS.ORDERS_CREATE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing orders:create permission',
            });
            continue;
          }
          const payload = createOrderSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            const existingOrder = await tx.order.findUnique({ where: { id: op.entityId } });
            if (!existingOrder) {
              const createdOrder = await tx.order.create({
                data: {
                  id: op.entityId,
                  customerId: payload.customerId,
                  createdById: req.authUser!.id,
                  status: 'ACTIVE',
                  customerDeadline: new Date(payload.customerDeadline),
                  totalAmount: new Prisma.Decimal(payload.totalAmount),
                  notes: payload.notes,
                },
              });
              for (const g of payload.garments) {
                const createdGarment = await tx.garment.create({
                  data: {
                    ...(g.id ? { id: g.id } : {}),
                    orderId: createdOrder.id,
                    garmentType: g.garmentType,
                    quantity: g.quantity,
                    designNotes: g.designNotes,
                    fulfilmentMethod: g.fulfilmentMethod,
                    measurementSnapshot: {
                      create: {
                        units: g.measurementSnapshot.units,
                        measurements: g.measurementSnapshot.measurements as Prisma.InputJsonValue,
                        sourceProfileVersion: g.measurementSnapshot.sourceProfileVersion ?? null,
                      },
                    },
                  },
                });
                await tx.task.create({
                  data: {
                    garmentId: createdGarment.id,
                    title: `Tailor ${g.garmentType} (x${g.quantity})`,
                    status: 'TODO',
                  },
                });
              }
            }
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('order:created', { orderId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'order' && op.operation === 'UPDATE') {
          if (!perms.has(PERMISSIONS.ORDERS_UPDATE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing orders:update permission',
            });
            continue;
          }
          const current = await prisma.order.findUnique({ where: { id: op.entityId } });
          if (!current) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Order not found',
            });
            continue;
          }
          if (op.expectedVersion && current.version !== op.expectedVersion) {
            await prisma.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'CONFLICT',
                errorMessage: `Version mismatch: expected ${op.expectedVersion}, server has ${current.version}`,
              },
            });
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'CONFLICT',
              errorMessage: `Order conflict (local v${op.expectedVersion}, server v${current.version})`,
              serverRecord: current,
            });
            continue;
          }
          const payload = updateOrderSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            await tx.order.update({
              where: { id: op.entityId },
              data: {
                ...(payload.status !== undefined ? { status: payload.status } : {}),
                ...(payload.customerDeadline !== undefined
                  ? { customerDeadline: new Date(payload.customerDeadline) }
                  : {}),
                ...(payload.totalAmount !== undefined
                  ? { totalAmount: new Prisma.Decimal(payload.totalAmount) }
                  : {}),
                ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
                version: { increment: 1 },
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('order:updated', { orderId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'task' && op.operation === 'CREATE') {
          if (!perms.has(PERMISSIONS.TASKS_CREATE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing tasks:create permission',
            });
            continue;
          }
          const payload = createTaskSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            const existingTask = await tx.task.findUnique({ where: { id: op.entityId } });
            if (!existingTask) {
              await tx.task.create({
                data: {
                  id: op.entityId,
                  garmentId: payload.garmentId,
                  assignedToId: payload.assignedTo ?? null,
                  title: payload.title,
                  internalDeadline: payload.internalDeadline
                    ? new Date(payload.internalDeadline)
                    : null,
                  events: {
                    create: { userId: req.authUser!.id, eventType: 'CREATED_OFFLINE' },
                  },
                },
              });
            }
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('task:created', { taskId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'task' && op.operation === 'UPDATE') {
          if (!perms.has(PERMISSIONS.TASKS_UPDATE_PROGRESS)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing tasks:update_progress permission',
            });
            continue;
          }
          const current = await prisma.task.findUnique({ where: { id: op.entityId } });
          if (!current) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Task not found',
            });
            continue;
          }
          if (op.expectedVersion && current.version !== op.expectedVersion) {
            await prisma.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'CONFLICT',
                errorMessage: `Version mismatch: expected ${op.expectedVersion}, server has ${current.version}`,
              },
            });
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'CONFLICT',
              errorMessage: `Task conflict (local v${op.expectedVersion}, server v${current.version})`,
              serverRecord: current,
            });
            continue;
          }
          const payload = updateTaskSchema.parse(op.payload);
          await prisma.$transaction(async (tx) => {
            await tx.task.update({
              where: { id: op.entityId },
              data: {
                ...(payload.status !== undefined ? { status: payload.status } : {}),
                ...(payload.assignedTo !== undefined ? { assignedToId: payload.assignedTo } : {}),
                version: { increment: 1 },
              },
            });
            await tx.taskEvent.create({
              data: {
                taskId: op.entityId,
                userId: req.authUser!.id,
                eventType: payload.status ? `STATUS_${payload.status}` : 'UPDATED_OFFLINE',
                notes: payload.notes,
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('task:updated', { taskId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'garment' && op.operation === 'UPDATE') {
          if (!perms.has(PERMISSIONS.ORDERS_UPDATE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing orders:update permission',
            });
            continue;
          }
          const payload = updateGarmentSchema.parse(op.payload);
          const current = await prisma.garment.findUnique({ where: { id: op.entityId } });
          if (!current) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Garment not found',
            });
            continue;
          }
          if (op.expectedVersion && current.version !== op.expectedVersion) {
            await prisma.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'CONFLICT',
                errorMessage: 'Garment version conflict',
              },
            });
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'CONFLICT',
              serverRecord: current,
            });
            continue;
          }
          await prisma.$transaction(async (tx) => {
            await tx.garment.update({
              where: { id: op.entityId },
              data: {
                ...(payload.garmentType !== undefined ? { garmentType: payload.garmentType } : {}),
                ...(payload.quantity !== undefined ? { quantity: payload.quantity } : {}),
                ...(payload.designNotes !== undefined ? { designNotes: payload.designNotes } : {}),
                ...(payload.fulfilmentMethod !== undefined ? { fulfilmentMethod: payload.fulfilmentMethod } : {}),
                version: { increment: 1 },
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('garment:updated', { garmentId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'measurementProfile' && op.operation === 'UPDATE') {
          if (!perms.has(PERMISSIONS.MEASUREMENTS_WRITE)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing measurements:write permission',
            });
            continue;
          }
          const payload = updateMeasurementProfileSchema.parse(op.payload);
          const current = await prisma.measurementProfile.findUnique({ where: { id: op.entityId } });
          if (!current) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Measurement profile not found',
            });
            continue;
          }
          await prisma.$transaction(async (tx) => {
            await tx.measurementProfile.update({
              where: { id: op.entityId },
              data: {
                ...(payload.garmentType !== undefined ? { garmentType: payload.garmentType } : {}),
                ...(payload.units !== undefined ? { units: payload.units } : {}),
                ...(payload.measurements !== undefined ? { measurements: payload.measurements as Prisma.InputJsonValue } : {}),
                version: { increment: 1 },
              },
            });
            await recordSync(tx, 'ACCEPTED');
          });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'qualityCheck' && op.operation === 'CREATE') {
          if (!perms.has(PERMISSIONS.QUALITY_CHECK)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing quality:check permission',
            });
            continue;
          }
          const raw = op.payload as Record<string, unknown>;
          const garmentId = typeof raw.garmentId === 'string' ? raw.garmentId : '';
          const payload = createQualityCheckSchema.parse(raw);
          await prisma.$transaction(async (tx) => {
            await tx.qualityCheck.create({ data: { id: op.entityId, garmentId, checkedById: req.authUser!.id, result: payload.result, notes: payload.notes } });
            await tx.garment.update({ where: { id: garmentId }, data: { qualityStatus: payload.result, version: { increment: 1 } } });
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('quality:checked', { garmentId, result: payload.result });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else if (op.entityType === 'payment' && op.operation === 'CREATE') {
          if (!perms.has(PERMISSIONS.PAYMENTS_RECORD)) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Missing payments:record permission',
            });
            continue;
          }
          const raw = op.payload as Record<string, unknown>;
          const orderId = typeof raw.orderId === 'string' ? raw.orderId : '';
          const payload = createPaymentSchema.parse(raw);
          if (!orderId) {
            results.push({
              operationId: op.operationId,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'REJECTED',
              errorMessage: 'Payment payload missing orderId',
            });
            continue;
          }
          await prisma.$transaction(async (tx) => {
            const existingPayment = await tx.payment.findUnique({ where: { id: op.entityId } });
            if (!existingPayment) {
              await tx.payment.create({
                data: {
                  id: op.entityId,
                  orderId,
                  amount: new Prisma.Decimal(payload.amount),
                  method: payload.method,
                  reference: payload.reference,
                  paidAt: payload.paidAt ? new Date(payload.paidAt) : new Date(),
                  recordedById: req.authUser!.id,
                },
              });
            }
            await recordSync(tx, 'ACCEPTED');
          });
          emitWorkshopEvent('payment:recorded', { orderId, paymentId: op.entityId });
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'ACCEPTED',
          });
        } else {
          results.push({
            operationId: op.operationId,
            entityType: op.entityType,
            entityId: op.entityId,
            status: 'REJECTED',
            errorMessage: `Unsupported sync operation: ${op.entityType}:${op.operation}`,
          });
        }
      } catch (err) {
        results.push({
          operationId: op.operationId,
          entityType: op.entityType,
          entityId: op.entityId,
          status: 'REJECTED',
          errorMessage: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }

    res.json({ results });
  }
);

// Pull remote changes since a given ISO timestamp
syncRouter.get(
  '/changes',
  requirePermission(PERMISSIONS.SYNC_DESKTOP),
  async (req, res) => {
    const sinceParam = typeof req.query.since === 'string' ? req.query.since : undefined;
    const since = sinceParam ? new Date(sinceParam) : new Date(0);
    if (sinceParam && Number.isNaN(since.getTime())) {
      res.status(400).json({ error: 'Invalid since timestamp' });
      return;
    }
    const canViewOrders = req.authUser!.permissions.has(PERMISSIONS.ORDERS_READ);
    const canViewDeliveries = req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE) || req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_ASSIGNED_READ);
    const canViewPayments = req.authUser!.permissions.has(PERMISSIONS.PAYMENTS_READ);

    const [customers, measurementProfiles, orders, tasks, payments, garments, qualityChecks, deliveries] = await Promise.all([
      canViewOrders ? prisma.customer.findMany({ where: { updatedAt: { gt: since } } }) : Promise.resolve([]),
      canViewOrders ? prisma.measurementProfile.findMany({ where: { updatedAt: { gt: since } } }) : Promise.resolve([]),
      canViewOrders ? prisma.order.findMany({ where: { updatedAt: { gt: since } }, include: { garments: true } }) : Promise.resolve([]),
      canViewOrders ? prisma.task.findMany({ where: { updatedAt: { gt: since } } }) : Promise.resolve([]),
      canViewPayments ? prisma.payment.findMany({ where: { createdAt: { gt: since } } }) : Promise.resolve([]),
      canViewOrders ? prisma.garment.findMany({ where: { updatedAt: { gt: since } }, include: { measurementSnapshot: true } }) : Promise.resolve([]),
      canViewOrders ? prisma.qualityCheck.findMany({ where: { checkedAt: { gt: since } }, include: { checkedBy: { select: { id: true, name: true } } } }) : Promise.resolve([]),
      canViewDeliveries ? prisma.delivery.findMany({ where: { updatedAt: { gt: since } }, include: { items: true, events: true } }) : Promise.resolve([]),
    ]);

    res.json({
      serverTime: new Date().toISOString(),
      changes: { customers, measurementProfiles, orders, tasks, payments, garments, qualityChecks, deliveries },
    });
  }
);
