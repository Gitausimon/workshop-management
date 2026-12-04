import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PermissionKey } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';

export interface AuthUser {
  id: string;
  name: string;
  identifier: string;
  roles: string[];
  permissions: Set<string>;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

interface TokenPayload {
  sub: string;
  tokenVersion: number;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required');
  return secret;
}

export function getJwtRefreshSecret(): string {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error('JWT_REFRESH_SECRET is required');
  return secret;
}

export function signAccessToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ sub: userId, tokenVersion, type: 'access' }, getJwtSecret(), {
    expiresIn: '15m',
    issuer: 'styles-by-gathoni',
    audience: 'workshop-api',
  });
}

export function signRefreshToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ sub: userId, tokenVersion, type: 'refresh' }, getJwtRefreshSecret(), {
    expiresIn: '30d',
    issuer: 'styles-by-gathoni',
    audience: 'workshop-refresh',
  });
}

export function verifyRefreshToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, getJwtRefreshSecret(), {
    issuer: 'styles-by-gathoni',
    audience: 'workshop-refresh',
  }) as TokenPayload & { type?: string };
  if (decoded.type !== 'refresh') throw new Error('Invalid refresh token');
  return decoded;
}

export async function resolveUserPermissions(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: {
        include: {
          role: {
            include: {
              permissions: { include: { permission: true } },
            },
          },
        },
      },
      permissionOverrides: {
        include: { permission: true },
      },
    },
  });

  if (!user || !user.active) return null;

  const permissions = new Set<string>();
  const roles: string[] = [];

  for (const ur of user.roles) {
    roles.push(ur.role.name);
    for (const rp of ur.role.permissions) {
      permissions.add(rp.permission.key);
    }
  }

  // Apply per-user overrides (deny takes precedence if applied after grants)
  for (const ov of user.permissionOverrides) {
    if (ov.effect === 'grant') {
      permissions.add(ov.permission.key);
    }
  }
  for (const ov of user.permissionOverrides) {
    if (ov.effect === 'deny') {
      permissions.delete(ov.permission.key);
    }
  }

  return {
    user,
    authUser: {
      id: user.id,
      name: user.name,
      identifier: user.identifier,
      roles,
      permissions,
    } satisfies AuthUser,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      issuer: 'styles-by-gathoni',
      audience: 'workshop-api',
    }) as TokenPayload & { type?: string };
    if (decoded.type !== 'access') {
      res.status(401).json({ error: 'Invalid token type' });
      return;
    }
    const resolved = await resolveUserPermissions(decoded.sub);
    if (!resolved || resolved.user.tokenVersion !== decoded.tokenVersion) {
      res.status(401).json({ error: 'Session expired or revoked' });
      return;
    }

    req.authUser = resolved.authUser;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requirePermission(permission: PermissionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!req.authUser.permissions.has(permission)) {
      res.status(403).json({ error: 'Forbidden: missing required permission', permission });
      return;
    }
    next();
  };
}

