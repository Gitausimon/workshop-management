import { Router } from 'express';
import { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  createGarmentInputSchema,
  createOrderSchema,
  createPaymentSchema,
  updateOrderSchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';
import { notifyUsersWithPermission } from '../services/notifications.js';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.get('/', requirePermission(PERMISSIONS.ORDERS_READ), async (req, res) => {
  const canViewPayments = req.authUser!.permissions.has(PERMISSIONS.PAYMENTS_READ);

  const orders = await prisma.order.findMany({
      select: {
        id: true,
        customerId: true,
        status: true,
        customerDeadline: true,
        notes: true,
        version: true,
        createdAt: true,
        totalAmount: canViewPayments,
        customer: { select: { id: true, name: true, phone: true } },
        garments: {
          select: {
            id: true,
            garmentType: true,
            quantity: true,
            designNotes: true,
            productionStatus: true,
            qualityStatus: true,
            fulfilmentMethod: true,
            fulfilmentStatus: true,
            version: true,
          },
        },
      },
    orderBy: { customerDeadline: 'asc' },
    take: 100,
  });

  res.json({ orders });
});

ordersRouter.post(
  '/',
  requirePermission(PERMISSIONS.ORDERS_CREATE),
  validateBody(createOrderSchema),
  async (req, res) => {
    const { id, customerId, customerDeadline, totalAmount, notes, garments } = req.body;

    // Workers can create and activate orders directly (confirmed policy)
    const order = await prisma.$transaction(async (tx) => {
      const createdOrder = await tx.order.create({
        data: {
          ...(id ? { id } : {}),
          customerId,
          createdById: req.authUser!.id,
          status: 'ACTIVE',
          customerDeadline: new Date(customerDeadline),
          totalAmount: new Prisma.Decimal(totalAmount),
          notes,
        },
      });

      for (const g of garments) {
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

        // Create initial production task for each garment so it enters the shared queue
        await tx.task.create({
          data: {
            garmentId: createdGarment.id,
            title: `Tailor ${g.garmentType} (x${g.quantity})`,
            status: 'TODO',
          },
        });
      }

      return tx.order.findUniqueOrThrow({
        where: { id: createdOrder.id },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          garments: { include: { measurementSnapshot: true, tasks: true } },
        },
      });
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: order.id,
    });

    emitWorkshopEvent('order:created', { orderId: order.id });
    await notifyUsersWithPermission(
      PERMISSIONS.TASKS_QUEUE_READ,
      {
        type: 'ORDER_CREATED',
        title: 'New Order in Workshop',
        message: `${order.customer.name}: ${order.garments.map((g) => g.garmentType).join(', ')}`,
        entityType: 'order',
        entityId: order.id,
      },
      req.authUser!.id
    );
    res.status(201).json({ order });
  }
);

ordersRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.ORDERS_UPDATE),
  validateBody(updateOrderSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { status, customerDeadline, totalAmount, notes, version } = req.body;

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({
        error: 'Order was updated by someone else. Refresh and try again.',
        currentVersion: existing.version,
      });
      return;
    }

    const updated = await prisma.order.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(customerDeadline !== undefined ? { customerDeadline: new Date(customerDeadline) } : {}),
        ...(totalAmount !== undefined ? { totalAmount: new Prisma.Decimal(totalAmount) } : {}),
        ...(notes !== undefined ? { notes } : {}),
        version: { increment: 1 },
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        garments: true,
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ORDER_UPDATED',
      entityType: 'order',
      entityId: updated.id,
      metadata: { status, customerDeadline },
    });

    emitWorkshopEvent('order:updated', { orderId: updated.id });
    res.json({ order: updated });
  }
);

ordersRouter.post(
  '/:id/garments',
  requirePermission(PERMISSIONS.ORDERS_UPDATE),
  validateBody(createGarmentInputSchema),
  async (req, res) => {
    const orderId = paramStr(req.params.id);
    const g = req.body;

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const garment = await prisma.$transaction(async (tx) => {
      const created = await tx.garment.create({
        data: {
          ...(g.id ? { id: g.id } : {}),
          orderId,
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
        include: { measurementSnapshot: true },
      });

      await tx.task.create({
        data: {
          garmentId: created.id,
          title: `Tailor ${g.garmentType} (x${g.quantity})`,
          status: 'TODO',
        },
      });

      await tx.order.update({ where: { id: orderId }, data: { version: { increment: 1 } } });

      return created;
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'GARMENT_ADDED',
      entityType: 'garment',
      entityId: garment.id,
      metadata: { orderId },
    });

    emitWorkshopEvent('order:updated', { orderId, garmentId: garment.id });
    res.status(201).json({ garment });
  }
);

ordersRouter.get('/:id', requirePermission(PERMISSIONS.ORDERS_READ), async (req, res) => {
  const canViewPayments = req.authUser!.permissions.has(PERMISSIONS.PAYMENTS_READ);
  const canViewMeasurements = req.authUser!.permissions.has(PERMISSIONS.MEASUREMENTS_READ);

  const order = await prisma.order.findUnique({
    where: { id: paramStr(req.params.id) },
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      garments: {
        include: {
          measurementSnapshot: canViewMeasurements,
          tasks: true,
          qualityChecks: { orderBy: { checkedAt: 'desc' } },
        },
      },
      payments: canViewPayments ? { orderBy: { paidAt: 'desc' } } : false,
    },
  });

  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  res.json({ order });
});

ordersRouter.get(
  '/:id/payments',
  requirePermission(PERMISSIONS.PAYMENTS_READ),
  async (req, res) => {
    const orderId = paramStr(req.params.id);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, totalAmount: true },
    });
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const payments = await prisma.payment.findMany({
      where: { orderId },
      orderBy: { paidAt: 'desc' },
    });

    const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const balance = Number(order.totalAmount) - totalPaid;

    res.json({
      orderId: order.id,
      totalAmount: Number(order.totalAmount),
      totalPaid,
      balance,
      payments,
    });
  }
);

ordersRouter.post(
  '/:id/payments',
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  validateBody(createPaymentSchema),
  async (req, res) => {
    const orderId = paramStr(req.params.id);
    const { id, amount, method, reference, paidAt } = req.body;

    const payment = await prisma.payment.create({
      data: {
        ...(id ? { id } : {}),
        orderId,
        amount: new Prisma.Decimal(amount),
        method,
        reference,
        paidAt: paidAt ? new Date(paidAt) : new Date(),
        recordedById: req.authUser!.id,
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: payment.id,
      metadata: { orderId, amount, method },
    });

    emitWorkshopEvent('payment:recorded', { orderId, paymentId: payment.id });
    res.status(201).json({ payment });
  }
);

