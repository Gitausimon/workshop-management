import { Router } from 'express';
import { PERMISSIONS } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const calendarRouter = Router();
calendarRouter.use(requireAuth);

calendarRouter.get('/', requirePermission(PERMISSIONS.ORDERS_READ), async (req, res) => {
  const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
  const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;

  const now = new Date();
  const from = fromStr ? new Date(fromStr) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = toStr ? new Date(toStr) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

  const [orders, tasks] = await Promise.all([
    prisma.order.findMany({
      where: {
        customerDeadline: { gte: from, lte: to },
        status: { not: 'CANCELLED' },
      },
      select: {
        id: true,
        status: true,
        customerDeadline: true,
        customer: { select: { id: true, name: true } },
        garments: { select: { id: true, garmentType: true, quantity: true, productionStatus: true } },
      },
      orderBy: { customerDeadline: 'asc' },
    }),
    prisma.task.findMany({
      where: {
        internalDeadline: { gte: from, lte: to },
      },
      select: {
        id: true,
        title: true,
        status: true,
        internalDeadline: true,
        assignedTo: { select: { id: true, name: true } },
        garment: {
          select: {
            id: true,
            garmentType: true,
            order: { select: { id: true, customer: { select: { name: true } } } },
          },
        },
      },
      orderBy: { internalDeadline: 'asc' },
    }),
  ]);

  const events = [
    ...orders.map((o) => ({
      id: `order-${o.id}`,
      type: 'CUSTOMER_DEADLINE' as const,
      date: o.customerDeadline,
      title: `${o.customer.name} — ${o.garments.map((g) => `${g.garmentType} (x${g.quantity})`).join(', ')}`,
      status: o.status,
      overdue: o.status === 'ACTIVE' && o.customerDeadline < now,
    })),
    ...tasks.map((t) => ({
      id: `task-${t.id}`,
      type: 'TASK_DEADLINE' as const,
      date: t.internalDeadline!,
      title: `${t.title} (${t.garment.order.customer.name})`,
      assignee: t.assignedTo?.name ?? 'Unassigned',
      status: t.status,
      overdue: t.status !== 'COMPLETED' && t.internalDeadline! < now,
    })),
  ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  res.json({ from: from.toISOString(), to: to.toISOString(), events });
});

