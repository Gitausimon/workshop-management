import { Router } from 'express';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { requireAuth } from '../middleware/auth.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res) => {
  const unreadOnly = req.query.unread === 'true';
  const notifications = await prisma.notification.findMany({
    where: {
      userId: req.authUser!.id,
      ...(unreadOnly ? { readAt: null } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const unreadCount = await prisma.notification.count({
    where: { userId: req.authUser!.id, readAt: null },
  });

  res.json({ notifications, unreadCount });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const id = paramStr(req.params.id);
  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing || existing.userId !== req.authUser!.id) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }

  const notification = await prisma.notification.update({
    where: { id },
    data: { readAt: existing.readAt ?? new Date() },
  });

  res.json({ notification });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.authUser!.id, readAt: null },
    data: { readAt: new Date() },
  });

  res.json({ ok: true });
});

