import { Router } from 'express';
import { PERMISSIONS, syncPushSchema } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

export const syncRouter = Router();
syncRouter.use(requireAuth);

// Idempotent outbox push from Electron desktop client
syncRouter.post(
  '/push',
  requirePermission(PERMISSIONS.SYNC_DESKTOP),
  validateBody(syncPushSchema),
  async (req, res) => {
    const { deviceId, operations } = req.body;
    const results: Array<{
      operationId: string;
      status: 'ACCEPTED' | 'DUPLICATE' | 'CONFLICT' | 'REJECTED';
      errorMessage?: string;
    }> = [];

    for (const op of operations) {
      const existing = await prisma.syncOperation.findUnique({
        where: { operationId: op.operationId },
      });

      if (existing) {
        results.push({ operationId: op.operationId, status: 'DUPLICATE' });
        continue;
      }

      try {
        if (op.entityType === 'customer' && op.operation === 'CREATE') {
          const payload = op.payload as { name: string; phone: string; notes?: string };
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
            await tx.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'ACCEPTED',
              },
            });
          });
          results.push({ operationId: op.operationId, status: 'ACCEPTED' });
        } else if (op.entityType === 'customer' && op.operation === 'UPDATE') {
          const current = await prisma.customer.findUnique({ where: { id: op.entityId } });
          if (current && op.expectedVersion && current.version !== op.expectedVersion) {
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
              status: 'CONFLICT',
              errorMessage: 'Version conflict detected',
            });
            continue;
          }

          const payload = op.payload as { name?: string; phone?: string; notes?: string };
          await prisma.$transaction(async (tx) => {
            await tx.customer.update({
              where: { id: op.entityId },
              data: {
                ...(payload.name ? { name: payload.name } : {}),
                ...(payload.phone ? { phone: payload.phone } : {}),
                ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
                version: { increment: 1 },
              },
            });
            await tx.syncOperation.create({
              data: {
                deviceId,
                operationId: op.operationId,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'ACCEPTED',
              },
            });
          });
          results.push({ operationId: op.operationId, status: 'ACCEPTED' });
        } else {
          results.push({
            operationId: op.operationId,
            status: 'REJECTED',
            errorMessage: `Unsupported sync operation: ${op.entityType}:${op.operation}`,
          });
        }
      } catch (err) {
        results.push({
          operationId: op.operationId,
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

    const [customers, orders, tasks] = await Promise.all([
      prisma.customer.findMany({ where: { updatedAt: { gt: since } } }),
      prisma.order.findMany({
        where: { updatedAt: { gt: since } },
        include: { garments: true },
      }),
      prisma.task.findMany({ where: { updatedAt: { gt: since } } }),
    ]);

    res.json({
      serverTime: new Date().toISOString(),
      changes: { customers, orders, tasks },
    });
  }
);

