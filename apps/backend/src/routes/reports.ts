import { Router } from 'express';
import { PERMISSIONS } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

reportsRouter.get('/summary', requirePermission(PERMISSIONS.PAYMENTS_READ), async (_req, res) => {
  const now = new Date();

  const [orders, payments, tasksByWorker, completedGarments, overdueOrders] = await Promise.all([
    prisma.order.findMany({
      where: { status: { not: 'CANCELLED' } },
      select: { id: true, status: true, totalAmount: true },
    }),
    prisma.payment.aggregate({
      _sum: { amount: true },
    }),
    prisma.task.groupBy({
      by: ['assignedToId'],
      where: { status: 'COMPLETED', assignedToId: { not: null } },
      _count: { id: true },
    }),
    prisma.garment.count({ where: { productionStatus: 'COMPLETED' } }),
    prisma.order.count({
      where: { status: 'ACTIVE', customerDeadline: { lt: now } },
    }),
  ]);

  const workerIds = tasksByWorker
    .map((t) => t.assignedToId)
    .filter((id): id is string => Boolean(id));
  const workers = workerIds.length
    ? await prisma.user.findMany({
        where: { id: { in: workerIds } },
        select: { id: true, name: true },
      })
    : [];
  const workerNameMap = new Map(workers.map((w) => [w.id, w.name]));

  const totalOrderValue = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
  const totalCollected = Number(payments._sum.amount ?? 0);
  const outstandingBalance = totalOrderValue - totalCollected;

  res.json({
    summary: {
      totalOrders: orders.length,
      activeOrders: orders.filter((o) => o.status === 'ACTIVE').length,
      overdueOrders,
      completedGarments,
      totalOrderValue,
      totalCollected,
      outstandingBalance,
      workerCompletions: tasksByWorker.map((t) => ({
        workerId: t.assignedToId!,
        workerName: workerNameMap.get(t.assignedToId!) ?? 'Unknown',
        completedTasks: t._count.id,
      })),
    },
  });
});

