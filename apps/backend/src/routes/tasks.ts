import { Router } from 'express';
import {
  PERMISSIONS,
  createTaskSchema,
  updateTaskSchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { emitWorkshopEvent } from '../sockets/index.js';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

// Shared production queue (visible to tailors & admins)
tasksRouter.get('/', requirePermission(PERMISSIONS.TASKS_QUEUE_READ), async (req, res) => {
  const mineOnly = req.query.mine === 'true';
  const canViewMeasurements = req.authUser!.permissions.has(PERMISSIONS.MEASUREMENTS_READ);

  const tasks = await prisma.task.findMany({
    where: mineOnly ? { assignedToId: req.authUser!.id } : undefined,
    include: {
      assignedTo: { select: { id: true, name: true } },
      garment: {
        select: {
          id: true,
          garmentType: true,
          quantity: true,
          designNotes: true,
          productionStatus: true,
          qualityStatus: true,
          measurementSnapshot: canViewMeasurements,
          order: {
            select: {
              id: true,
              customerDeadline: true,
              customer: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  res.json({ tasks });
});

tasksRouter.post(
  '/',
  requirePermission(PERMISSIONS.TASKS_CREATE),
  validateBody(createTaskSchema),
  async (req, res) => {
    const { id, garmentId, assignedTo, title, internalDeadline } = req.body;
    const task = await prisma.task.create({
      data: {
        ...(id ? { id } : {}),
        garmentId,
        assignedToId: assignedTo ?? null,
        title,
        internalDeadline: internalDeadline ? new Date(internalDeadline) : null,
        events: {
          create: {
            userId: req.authUser!.id,
            eventType: 'CREATED',
          },
        },
      },
    });

    emitWorkshopEvent('task:created', { taskId: task.id, garmentId });
    res.status(201).json({ task });
  }
);

tasksRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.TASKS_UPDATE_PROGRESS),
  validateBody(updateTaskSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { status, assignedTo, notes } = req.body;

    if (assignedTo !== undefined && !req.authUser!.permissions.has(PERMISSIONS.TASKS_ASSIGN)) {
      res.status(403).json({ error: 'Forbidden: missing tasks:assign permission' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id },
        data: {
          ...(status !== undefined ? { status } : {}),
          ...(assignedTo !== undefined ? { assignedToId: assignedTo } : {}),
          version: { increment: 1 },
        },
      });

      await tx.taskEvent.create({
        data: {
          taskId: id,
          userId: req.authUser!.id,
          eventType: status ? `STATUS_${status}` : 'UPDATED',
          notes,
        },
      });

      // Update garment production status based on tasks
      if (status) {
        const siblingTasks = await tx.task.findMany({
          where: { garmentId: task.garmentId },
          select: { status: true },
        });
        const allCompleted = siblingTasks.every((t) => t.status === 'COMPLETED');
        const anyInProgress = siblingTasks.some((t) => t.status === 'IN_PROGRESS');

        await tx.garment.update({
          where: { id: task.garmentId },
          data: {
            productionStatus: allCompleted
              ? 'COMPLETED'
              : anyInProgress
                ? 'IN_PROGRESS'
                : 'PENDING',
            version: { increment: 1 },
          },
        });
      }

      return task;
    });

    emitWorkshopEvent('task:updated', { taskId: updated.id, status: updated.status });
    res.json({ task: updated });
  }
);

