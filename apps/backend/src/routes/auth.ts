import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { loginSchema } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  requireAuth,
  resolveUserPermissions,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { disconnectUser } from '../sockets/index.js';

export const authRouter = Router();

authRouter.post('/login', validateBody(loginSchema), async (req, res) => {
  const { identifier, password } = req.body;
  const user = await prisma.user.findUnique({ where: { identifier } });

  if (!user || !user.active) {
    res.status(401).json({ error: 'Invalid credentials or inactive account' });
    return;
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const resolved = await resolveUserPermissions(user.id);
  if (!resolved) {
    res.status(401).json({ error: 'Account unavailable' });
    return;
  }

  const token = signAccessToken(user.id, user.tokenVersion);
  const refreshToken = signRefreshToken(user.id, user.tokenVersion);
  await recordAuditLog({
    userId: user.id,
    action: 'AUTH_LOGIN',
    entityType: 'user',
    entityId: user.id,
  });

  res.json({
    token,
    refreshToken,
    user: {
      id: resolved.authUser.id,
      name: resolved.authUser.name,
      identifier: resolved.authUser.identifier,
      roles: resolved.authUser.roles,
      permissions: Array.from(resolved.authUser.permissions),
    },
  });
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  await prisma.user.update({
    where: { id: req.authUser!.id },
    data: { tokenVersion: { increment: 1 } },
  });

  await recordAuditLog({
    userId: req.authUser!.id,
    action: 'AUTH_LOGOUT',
    entityType: 'user',
    entityId: req.authUser!.id,
  });

  disconnectUser(req.authUser!.id);

  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.authUser!.id,
      name: req.authUser!.name,
      identifier: req.authUser!.identifier,
      roles: req.authUser!.roles,
      permissions: Array.from(req.authUser!.permissions),
    },
  });
});

authRouter.post('/refresh', async (req, res) => {
  const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  if (!refreshToken) {
    res.status(400).json({ error: 'Refresh token is required' });
    return;
  }

  try {
    const decoded = verifyRefreshToken(refreshToken);
    const resolved = await resolveUserPermissions(decoded.sub);
    if (!resolved || resolved.user.tokenVersion !== decoded.tokenVersion) {
      res.status(401).json({ error: 'Session expired or revoked' });
      return;
    }

    res.json({
      token: signAccessToken(resolved.user.id, resolved.user.tokenVersion),
      refreshToken: signRefreshToken(resolved.user.id, resolved.user.tokenVersion),
      user: {
        id: resolved.authUser.id,
        name: resolved.authUser.name,
        identifier: resolved.authUser.identifier,
        roles: resolved.authUser.roles,
        permissions: Array.from(resolved.authUser.permissions),
      },
    });
  } catch {
    res.status(401).json({ error: 'Invalid or expired refresh token' });
  }
});

