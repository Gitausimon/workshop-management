import { Router } from 'express';
import { PERMISSIONS, createQualityCheckSchema } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';
import { notifyUsersWithPermission } from '../services/notifications.js';

export const qualityRouter = Router();
qualityRouter.use(requireAuth);

qualityRouter.post(
  '/garments/:id/quality-checks',
  requirePermission(PERMISSIONS.QUALITY_CHECK),
  validateBody(createQualityCheckSchema),
  async (req, res) => {
    const garmentId = paramStr(req.params.id);
    const { result, notes } = req.body;

    const garment = await prisma.garment.findUnique({ where: { id: garmentId } });
    if (!garment) {
      res.status(404).json({ error: 'Garment not found' });
      return;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const check = await tx.qualityCheck.create({
        data: {
          garmentId,
          checkedById: req.authUser!.id,
          result,
          notes,
        },
      });

      const updatedGarment = await tx.garment.update({
        where: { id: garmentId },
        data:
          result === 'PASSED'
            ? {
                qualityStatus: 'PASSED',
                fulfilmentStatus: 'READY',
                version: { increment: 1 },
              }
            : {
                qualityStatus: 'FAILED',
                productionStatus: 'REWORK',
                fulfilmentStatus: 'NOT_READY',
                version: { increment: 1 },
              },
      });

      return { check, garment: updatedGarment };
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: `QUALITY_CHECK_${result}`,
      entityType: 'garment',
      entityId: garmentId,
      metadata: { notes },
    });

    emitWorkshopEvent('quality:checked', { garmentId, result });
    await notifyUsersWithPermission(
      result === 'FAILED' ? PERMISSIONS.TASKS_QUEUE_READ : PERMISSIONS.DELIVERIES_MANAGE,
      {
        type: `QUALITY_${result}`,
        title: result === 'PASSED' ? 'Garment Passed Inspection' : 'Garment Needs Rework',
        message:
          result === 'PASSED'
            ? `${garment.garmentType} passed quality control and is ready for fulfilment.`
            : `${garment.garmentType} failed quality control${notes ? `: ${notes}` : ''}`,
        entityType: 'garment',
        entityId: garmentId,
      },
      req.authUser!.id
    );
    res.status(201).json(outcome);
  }
);

// Mark an approved garment as collected at the workshop by the customer
qualityRouter.post(
  '/garments/:id/collect',
  requirePermission(PERMISSIONS.DELIVERIES_MANAGE),
  async (req, res) => {
    const garmentId = paramStr(req.params.id);
    const garment = await prisma.garment.findUnique({ where: { id: garmentId } });
    if (!garment) {
      res.status(404).json({ error: 'Garment not found' });
      return;
    }
    if (garment.qualityStatus !== 'PASSED') {
      res.status(400).json({ error: 'Garment must pass quality check before customer pickup' });
      return;
    }

    const updated = await prisma.garment.update({
      where: { id: garmentId },
      data: {
        fulfilmentMethod: 'COLLECTION',
        fulfilmentStatus: 'COMPLETED',
        version: { increment: 1 },
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'GARMENT_COLLECTED_AT_WORKSHOP',
      entityType: 'garment',
      entityId: garmentId,
    });

    emitWorkshopEvent('garment:collected', { garmentId });
    res.json({ garment: updated });
  }
);

