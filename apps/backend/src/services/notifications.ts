import { Prisma } from '@prisma/client';
import type { PermissionKey } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { emitToUser } from '../sockets/index.js';

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
}

export async function createNotification(input: CreateNotificationInput) {
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      payload: input.payload ? (input.payload as Prisma.InputJsonValue) : undefined,
    },
  });

  emitToUser(input.userId, 'notification:new', { notification });
  return notification;
}

export async function notifyUsersWithPermission(
  permissionKey: PermissionKey,
  data: Omit<CreateNotificationInput, 'userId'>,
  excludeUserId?: string
) {
  const users = await prisma.user.findMany({
    where: {
      active: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      OR: [
        {
          roles: {
            some: {
              role: {
                permissions: {
                  some: { permission: { key: permissionKey } },
                },
              },
            },
          },
        },
        {
          permissionOverrides: {
            some: {
              effect: 'grant',
              permission: { key: permissionKey },
            },
          },
        },
      ],
    },
    select: { id: true },
  });

  if (users.length === 0) return [];

  const created = await Promise.all(
    users.map((u) => createNotification({ ...data, userId: u.id }))
  );
  return created;
}

