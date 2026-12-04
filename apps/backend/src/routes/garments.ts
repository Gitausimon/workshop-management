import { Router } from 'express';
import { PERMISSIONS, updateGarmentSchema } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';

export const garmentsRouter = Router();
garmentsRouter.use(requireAuth);

garmentsRouter.get('/:id', requirePermission(PERMISSIONS.ORDERS_READ), async (req, res) => {
  const canViewMeasurements = req.authUser!.permissions.has(PERMISSIONS.MEASUREMENTS_READ);
  const garment = await prisma.garment.findUnique({
    where: { id: paramStr(req.params.id) },
    include: {
      measurementSnapshot: canViewMeasurements,
      tasks: true,
      qualityChecks: { orderBy: { checkedAt: 'desc' } },
      order: {
        select: {
          id: true,
          customerDeadline: true,
          customer: { select: { id: true, name: true, phone: true } },
        },
      },
    },
  });

  if (!garment) {
    res.status(404).json({ error: 'Garment not found' });
    return;
  }

  res.json({ garment });
});

garmentsRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.ORDERS_UPDATE),
  validateBody(updateGarmentSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { garmentType, quantity, designNotes, fulfilmentMethod, version } = req.body;

    const existing = await prisma.garment.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Garment not found' });
      return;
    }
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({
        error: 'Garment was updated by someone else. Refresh and try again.',
        currentVersion: existing.version,
      });
      return;
    }

    const garment = await prisma.garment.update({
      where: { id },
      data: {
        ...(garmentType !== undefined ? { garmentType } : {}),
        ...(quantity !== undefined ? { quantity } : {}),
        ...(designNotes !== undefined ? { designNotes } : {}),
        ...(fulfilmentMethod !== undefined ? { fulfilmentMethod } : {}),
        version: { increment: 1 },
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'GARMENT_UPDATED',
      entityType: 'garment',
      entityId: id,
    });

    emitWorkshopEvent('order:updated', { orderId: garment.orderId, garmentId: id });
    res.json({ garment });
  }
);

