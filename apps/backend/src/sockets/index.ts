import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { PERMISSIONS, type PermissionKey } from '@workshop/shared';
import { getJwtSecret, resolveUserPermissions, type AuthUser } from '../middleware/auth.js';

let io: Server | null = null;

interface TokenPayload {
  sub: string;
  tokenVersion: number;
}

export function initSockets(httpServer: HttpServer, corsOrigin: string | string[]) {
  io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers.authorization;
      const rawToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
            ? authHeader.slice('Bearer '.length).trim()
            : null;

      if (!rawToken) {
        next(new Error('Authentication required'));
        return;
      }

      const decoded = jwt.verify(rawToken, getJwtSecret()) as TokenPayload;
      const resolved = await resolveUserPermissions(decoded.sub);
      if (!resolved || resolved.user.tokenVersion !== decoded.tokenVersion) {
        next(new Error('Session expired or revoked'));
        return;
      }

      socket.data.authUser = resolved.authUser;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const authUser = socket.data.authUser as AuthUser | undefined;
    if (!authUser) {
      socket.disconnect();
      return;
    }

    socket.join(`user:${authUser.id}`);
    for (const perm of authUser.permissions) {
      socket.join(`perm:${perm}`);
    }
  });

  return io;
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export function emitToPermissions(permissions: PermissionKey[], event: string, payload: unknown) {
  if (!io || permissions.length === 0) return;
  const rooms = permissions.map((p) => `perm:${p}`);
  io.to(rooms).emit(event, payload);
}

/**
 * Emit workshop events scoped to authorized roles/users so delivery personnel
 * never receive production queue, order, or quality-check events.
 */
export function emitWorkshopEvent(
  event: string,
  payload: Record<string, unknown> = {},
  targetUserId?: string
) {
  if (!io) return;

  if (event.startsWith('delivery:')) {
    const rooms = [`perm:${PERMISSIONS.DELIVERIES_MANAGE}`];
    const assignedTo =
      targetUserId || (typeof payload.assignedTo === 'string' ? payload.assignedTo : undefined);
    if (assignedTo) {
      rooms.push(`user:${assignedTo}`);
    }
    io.to(rooms).emit(event, payload);
    return;
  }

  if (event.startsWith('payment:')) {
    io.to(`perm:${PERMISSIONS.PAYMENTS_READ}`).emit(event, payload);
    return;
  }

  if (event.startsWith('quality:') || event.startsWith('garment:')) {
    io.to([
      `perm:${PERMISSIONS.ORDERS_READ}`,
      `perm:${PERMISSIONS.TASKS_QUEUE_READ}`,
      `perm:${PERMISSIONS.QUALITY_CHECK}`,
    ]).emit(event, payload);
    return;
  }

  // Orders, tasks, customers
  io.to([`perm:${PERMISSIONS.ORDERS_READ}`, `perm:${PERMISSIONS.TASKS_QUEUE_READ}`]).emit(
    event,
    payload
  );
}

export function disconnectUser(userId: string) {
  if (!io) return;
  io.in(`user:${userId}`).disconnectSockets(true);
}
