import { Router } from 'express';
import {
  PERMISSIONS,
  completeDeliverySchema,
  createDeliverySchema,
  failDeliverySchema,
  reassignDeliverySchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';
import { createNotification, notifyUsersWithPermission } from '../services/notifications.js';

export const deliveriesRouter = Router();
deliveriesRouter.use(requireAuth);

// Purpose-built restricted DTO for delivery personnel
function toDeliveryDto(d: {
  id: string;
  assignedToId: string;
  status: string;
  scheduledAt: Date | null;
  customerNameSnapshot: string;
  customerPhoneSnapshot: string;
  deliveryAddress: string;
  deliveryNotes: string | null;
  recipientName: string | null;
  collectedAt: Date | null;
  deliveredAt: Date | null;
  items: Array<{
    id: string;
    quantity: number;
    itemStatus: string;
    garment: { id: string; garmentType: string };
  }>;
}) {
  return {
    id: d.id,
    assignedToId: d.assignedToId,
    status: d.status,
    scheduledAt: d.scheduledAt,
    customerName: d.customerNameSnapshot,
    customerPhone: d.customerPhoneSnapshot,
    deliveryAddress: d.deliveryAddress,
    deliveryNotes: d.deliveryNotes,
    recipientName: d.recipientName,
    collectedAt: d.collectedAt,
    deliveredAt: d.deliveredAt,
    items: d.items.map((item) => ({
      id: item.id,
      garmentId: item.garment.id,
      garmentType: item.garment.garmentType,
      quantity: item.quantity,
      itemStatus: item.itemStatus,
    })),
  };
}

// Admin: list all dispatches
deliveriesRouter.get('/', requirePermission(PERMISSIONS.DELIVERIES_MANAGE), async (_req, res) => {
  const deliveries = await prisma.delivery.findMany({
    include: {
      assignedTo: { select: { id: true, name: true } },
      items: { include: { garment: { select: { id: true, garmentType: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ deliveries: deliveries.map(toDeliveryDto) });
});

// Admin: create & assign dispatch
deliveriesRouter.post(
  '/',
  requirePermission(PERMISSIONS.DELIVERIES_MANAGE),
  validateBody(createDeliverySchema),
  async (req, res) => {
    const {
      id,
      assignedTo,
      scheduledAt,
      customerNameSnapshot,
      customerPhoneSnapshot,
      deliveryAddress,
      deliveryNotes,
      items,
    } = req.body;

    // Verify all garments passed quality control and are eligible for delivery
    const garmentIds = items.map((i: { garmentId: string }) => i.garmentId);
    const garments = await prisma.garment.findMany({
      where: { id: { in: garmentIds } },
    });

    if (garments.length !== garmentIds.length) {
      res.status(404).json({ error: 'One or more garments not found' });
      return;
    }

    const notReady = garments.find((g) => g.qualityStatus !== 'PASSED');
    if (notReady) {
      res.status(400).json({
        error: 'Garment must pass quality control before dispatch',
        garmentId: notReady.id,
      });
      return;
    }

    const delivery = await prisma.$transaction(async (tx) => {
      const created = await tx.delivery.create({
        data: {
          ...(id ? { id } : {}),
          assignedToId: assignedTo,
          scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
          customerNameSnapshot,
          customerPhoneSnapshot,
          deliveryAddress,
          deliveryNotes,
          items: {
            create: items.map((i: { garmentId: string; quantity: number }) => ({
              garmentId: i.garmentId,
              quantity: i.quantity,
            })),
          },
          events: {
            create: {
              userId: req.authUser!.id,
              eventType: 'ASSIGNED',
            },
          },
        },
        include: {
          items: { include: { garment: { select: { id: true, garmentType: true } } } },
        },
      });

      await tx.garment.updateMany({
        where: { id: { in: garmentIds } },
        data: { fulfilmentStatus: 'DISPATCHED' },
      });

      return created;
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'DELIVERY_ASSIGNED',
      entityType: 'delivery',
      entityId: delivery.id,
      metadata: { assignedTo, garmentIds },
    });

    emitWorkshopEvent('delivery:assigned', { deliveryId: delivery.id, assignedTo });
    await createNotification({
      userId: assignedTo,
      type: 'DELIVERY_ASSIGNED',
      title: 'New Delivery Assigned',
      message: `${customerNameSnapshot} — ${deliveryAddress}`,
      entityType: 'delivery',
      entityId: delivery.id,
    });
    res.status(201).json({ delivery: toDeliveryDto(delivery) });
  }
);

// Delivery person: list only dispatches assigned to them
deliveriesRouter.get(
  '/assigned',
  requirePermission(PERMISSIONS.DELIVERIES_ASSIGNED_READ),
  async (req, res) => {
    const deliveries = await prisma.delivery.findMany({
      where: { assignedToId: req.authUser!.id },
      include: {
        items: { include: { garment: { select: { id: true, garmentType: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ deliveries: deliveries.map(toDeliveryDto) });
  }
);

// Delivery detail (strictly checks assignment unless user has DELIVERIES_MANAGE)
deliveriesRouter.get(
  '/:id',
  requirePermission(PERMISSIONS.DELIVERIES_ASSIGNED_READ),
  async (req, res) => {
    const delivery = await prisma.delivery.findUnique({
      where: { id: paramStr(req.params.id) },
      include: {
        items: { include: { garment: { select: { id: true, garmentType: true } } } },
      },
    });

    if (!delivery) {
      res.status(404).json({ error: 'Delivery not found' });
      return;
    }

    const isAdmin = req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE);
    if (!isAdmin && delivery.assignedToId !== req.authUser!.id) {
      res.status(403).json({ error: 'Forbidden: delivery is not assigned to you' });
      return;
    }

    res.json({ delivery: toDeliveryDto(delivery) });
  }
);

async function transitionDelivery(
  deliveryId: string,
  userId: string,
  targetStatus: 'COLLECTED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED',
  extraData: Record<string, unknown> = {},
  notes?: string
) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.delivery.update({
      where: { id: deliveryId },
      data: {
        status: targetStatus,
        ...extraData,
        version: { increment: 1 },
      },
      include: {
        items: { include: { garment: { select: { id: true, garmentType: true } } } },
      },
    });

    await tx.deliveryEvent.create({
      data: {
        deliveryId,
        userId,
        eventType: targetStatus,
        notes,
      },
    });

    if (targetStatus === 'DELIVERED') {
      const garmentIds = updated.items.map((i) => i.garment.id);
      await tx.garment.updateMany({
        where: { id: { in: garmentIds } },
        data: { fulfilmentStatus: 'COMPLETED' },
      });
    }

    return updated;
  });
}

async function assertAssignedOrAdmin(
  deliveryId: string,
  userId: string,
  isAdmin: boolean
): Promise<{ error: 404 | 403; message: string } | { delivery: unknown }> {
  const d = await prisma.delivery.findUnique({ where: { id: deliveryId } });
  if (!d) return { error: 404, message: 'Delivery not found' };
  if (!isAdmin && d.assignedToId !== userId) {
    return { error: 403, message: 'Forbidden: delivery is not assigned to you' };
  }
  return { delivery: d };
}

deliveriesRouter.post(
  '/:id/collect',
  requirePermission(PERMISSIONS.DELIVERIES_UPDATE_STATUS),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const check = await assertAssignedOrAdmin(
      deliveryId,
      req.authUser!.id,
      req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE)
    );
    if ('error' in check) {
      res.status(check.error).json({ error: check.message });
      return;
    }
    const updated = await transitionDelivery(deliveryId, req.authUser!.id, 'COLLECTED', {
      collectedAt: new Date(),
    });
    res.json({ delivery: toDeliveryDto(updated) });
  }
);

deliveriesRouter.post(
  '/:id/start',
  requirePermission(PERMISSIONS.DELIVERIES_UPDATE_STATUS),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const check = await assertAssignedOrAdmin(
      deliveryId,
      req.authUser!.id,
      req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE)
    );
    if ('error' in check) {
      res.status(check.error).json({ error: check.message });
      return;
    }
    const updated = await transitionDelivery(deliveryId, req.authUser!.id, 'OUT_FOR_DELIVERY');
    res.json({ delivery: toDeliveryDto(updated) });
  }
);

deliveriesRouter.post(
  '/:id/complete',
  requirePermission(PERMISSIONS.DELIVERIES_UPDATE_STATUS),
  validateBody(completeDeliverySchema),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const check = await assertAssignedOrAdmin(
      deliveryId,
      req.authUser!.id,
      req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE)
    );
    if ('error' in check) {
      res.status(check.error).json({ error: check.message });
      return;
    }
    const { recipientName, notes } = req.body;
    const updated = await transitionDelivery(
      deliveryId,
      req.authUser!.id,
      'DELIVERED',
      { recipientName, deliveredAt: new Date() },
      notes
    );

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'DELIVERY_COMPLETED',
      entityType: 'delivery',
      entityId: deliveryId,
      metadata: { recipientName },
    });

    emitWorkshopEvent('delivery:completed', { deliveryId, assignedTo: updated.assignedToId });
    await notifyUsersWithPermission(
      PERMISSIONS.DELIVERIES_MANAGE,
      {
        type: 'DELIVERY_COMPLETED',
        title: 'Delivery Completed',
        message: `Delivered to ${recipientName} (${updated.customerNameSnapshot})`,
        entityType: 'delivery',
        entityId: deliveryId,
      },
      req.authUser!.id
    );
    res.json({ delivery: toDeliveryDto(updated) });
  }
);

deliveriesRouter.post(
  '/:id/failed',
  requirePermission(PERMISSIONS.DELIVERIES_UPDATE_STATUS),
  validateBody(failDeliverySchema),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const check = await assertAssignedOrAdmin(
      deliveryId,
      req.authUser!.id,
      req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE)
    );
    if ('error' in check) {
      res.status(check.error).json({ error: check.message });
      return;
    }
    const { reason } = req.body;
    const updated = await transitionDelivery(
      deliveryId,
      req.authUser!.id,
      'FAILED',
      {},
      reason
    );

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'DELIVERY_FAILED',
      entityType: 'delivery',
      entityId: deliveryId,
      metadata: { reason },
    });

    emitWorkshopEvent('delivery:failed', { deliveryId, assignedTo: updated.assignedToId });
    await notifyUsersWithPermission(
      PERMISSIONS.DELIVERIES_MANAGE,
      {
        type: 'DELIVERY_FAILED',
        title: 'Delivery Failed / Returned',
        message: `${updated.customerNameSnapshot}: ${reason}`,
        entityType: 'delivery',
        entityId: deliveryId,
      },
      req.authUser!.id
    );
    res.json({ delivery: toDeliveryDto(updated) });
  }
);

deliveriesRouter.post(
  '/:id/reassign',
  requirePermission(PERMISSIONS.DELIVERIES_MANAGE),
  validateBody(reassignDeliverySchema),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const existing = await prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!existing) {
      res.status(404).json({ error: 'Delivery not found' });
      return;
    }
    if (existing.status === 'DELIVERED') {
      res.status(400).json({ error: 'Cannot reassign an already delivered dispatch' });
      return;
    }

    const { assignedTo, scheduledAt, deliveryAddress, deliveryNotes, version } = req.body;
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({ error: 'Delivery changed by someone else.', currentVersion: existing.version });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.delivery.update({
        where: { id: deliveryId },
        data: {
          assignedToId: assignedTo,
          status: existing.status === 'FAILED' ? 'ASSIGNED' : existing.status,
          ...(scheduledAt !== undefined
            ? { scheduledAt: scheduledAt ? new Date(scheduledAt) : null }
            : {}),
          ...(deliveryAddress !== undefined ? { deliveryAddress } : {}),
          ...(deliveryNotes !== undefined ? { deliveryNotes } : {}),
          version: { increment: 1 },
        },
        include: {
          items: { include: { garment: { select: { id: true, garmentType: true } } } },
        },
      });

      await tx.deliveryEvent.create({
        data: {
          deliveryId,
          userId: req.authUser!.id,
          eventType: 'REASSIGNED',
          notes: `Assigned to rider ${assignedTo}`,
        },
      });

      return next;
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'DELIVERY_REASSIGNED',
      entityType: 'delivery',
      entityId: deliveryId,
      metadata: { assignedTo },
    });

    emitWorkshopEvent('delivery:assigned', { deliveryId, assignedTo });
    await createNotification({
      userId: assignedTo,
      type: 'DELIVERY_ASSIGNED',
      title: 'Delivery Assigned to You',
      message: `${updated.customerNameSnapshot} — ${updated.deliveryAddress}`,
      entityType: 'delivery',
      entityId: deliveryId,
    });

    res.json({ delivery: toDeliveryDto(updated) });
  }
);

deliveriesRouter.get(
  '/:id/events',
  requirePermission(PERMISSIONS.DELIVERIES_ASSIGNED_READ),
  async (req, res) => {
    const deliveryId = paramStr(req.params.id);
    const check = await assertAssignedOrAdmin(
      deliveryId,
      req.authUser!.id,
      req.authUser!.permissions.has(PERMISSIONS.DELIVERIES_MANAGE)
    );
    if ('error' in check) {
      res.status(check.error).json({ error: check.message });
      return;
    }

    const events = await prisma.deliveryEvent.findMany({
      where: { deliveryId },
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ events });
  }
);

