import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  PERMISSIONS,
  createRoleSchema,
  createUserSchema,
  permissionOverrideSchema,
  updateRoleSchema,
  updateUserSchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { disconnectUser } from '../sockets/index.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get('/users', requirePermission(PERMISSIONS.USERS_READ), async (_req, res) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      identifier: true,
      active: true,
      createdAt: true,
      roles: { include: { role: { select: { id: true, name: true } } } },
      permissionOverrides: {
        include: { permission: { select: { key: true } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      identifier: u.identifier,
      active: u.active,
      createdAt: u.createdAt,
      roles: u.roles.map((r) => r.role),
      overrides: u.permissionOverrides.map((ov) => ({
        permissionKey: ov.permission.key,
        effect: ov.effect,
      })),
    })),
  });
});

usersRouter.post(
  '/users',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateBody(createUserSchema),
  async (req, res) => {
    const { name, identifier, password, roleIds, active } = req.body;
    const existing = await prisma.user.findUnique({ where: { identifier } });
    if (existing) {
      res.status(409).json({ error: 'An account with this identifier already exists' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: {
        name,
        identifier,
        passwordHash,
        active,
        roles: {
          create: roleIds.map((roleId: string) => ({ roleId })),
        },
      },
      include: { roles: { include: { role: true } } },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: created.id,
      metadata: { roleIds },
    });

    res.status(201).json({
      user: {
        id: created.id,
        name: created.name,
        identifier: created.identifier,
        active: created.active,
        roles: created.roles.map((r) => ({ id: r.role.id, name: r.role.name })),
      },
    });
  }
);

usersRouter.patch(
  '/users/:id',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateBody(updateUserSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { name, active, roleIds } = req.body;

    const updated = await prisma.$transaction(async (tx) => {
      if (roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({
          data: roleIds.map((roleId: string) => ({ userId: id, roleId })),
        });
      }

      // Revoke active tokens when account is deactivated or roles change
      const shouldRevoke = active === false || Boolean(roleIds);
      return tx.user.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(active !== undefined ? { active } : {}),
          ...(shouldRevoke ? { tokenVersion: { increment: 1 } } : {}),
        },
        include: { roles: { include: { role: true } } },
      });
    });

    // Disconnect user from active sessions if the account is deactivated
    if (active === false || Boolean(roleIds)) disconnectUser(id);

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: id,
      metadata: { active, roleIds },
    });

    res.json({
      user: {
        id: updated.id,
        name: updated.name,
        identifier: updated.identifier,
        active: updated.active,
        roles: updated.roles.map((r) => ({ id: r.role.id, name: r.role.name })),
      },
    });
  }
);

usersRouter.post(
  '/users/:id/overrides',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  validateBody(permissionOverrideSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { permissionKey, effect } = req.body;

    const perm = await prisma.permission.findUnique({ where: { key: permissionKey } });
    if (!perm) {
      res.status(404).json({ error: 'Permission key not found' });
      return;
    }

    await prisma.userPermissionOverride.upsert({
      where: { userId_permissionId: { userId: id, permissionId: perm.id } },
      update: { effect, grantedById: req.authUser!.id },
      create: {
        userId: id,
        permissionId: perm.id,
        effect,
        grantedById: req.authUser!.id,
      },
    });

    await prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'PERMISSION_OVERRIDE_SET',
      entityType: 'user',
      entityId: id,
      metadata: { permissionKey, effect },
    });

    disconnectUser(id);
    res.json({ ok: true });
  }
);

usersRouter.get('/roles', requirePermission(PERMISSIONS.USERS_READ), async (_req, res) => {
  const roles = await prisma.role.findMany({
    include: {
      permissions: { include: { permission: true } },
    },
    orderBy: { name: 'asc' },
  });

  res.json({
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isSystemRole: r.isSystemRole,
      permissions: r.permissions.map((p) => p.permission.key),
    })),
  });
});

usersRouter.post(
  '/roles',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  validateBody(createRoleSchema),
  async (req, res) => {
    const { name, description, permissionKeys } = req.body;
    const perms = await prisma.permission.findMany({
      where: { key: { in: permissionKeys } },
    });

    const role = await prisma.role.create({
      data: {
        name,
        description,
        isSystemRole: false,
        permissions: {
          create: perms.map((p) => ({ permissionId: p.id })),
        },
      },
      include: { permissions: { include: { permission: true } } },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ROLE_CREATED',
      entityType: 'role',
      entityId: role.id,
      metadata: { name, permissionKeys },
    });

    res.status(201).json({
      role: {
        id: role.id,
        name: role.name,
        description: role.description,
        isSystemRole: role.isSystemRole,
        permissions: role.permissions.map((p) => p.permission.key),
      },
    });
  }
);

usersRouter.patch(
  '/roles/:id',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  validateBody(updateRoleSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { name, description, permissionKeys } = req.body;

    const existing = await prisma.role.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    if (existing.isSystemRole && name && name !== existing.name) {
      res.status(400).json({ error: 'System roles cannot be renamed' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (permissionKeys !== undefined) {
        const perms = await tx.permission.findMany({
          where: { key: { in: permissionKeys } },
        });
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        if (perms.length > 0) {
          await tx.rolePermission.createMany({
            data: perms.map((p) => ({ roleId: id, permissionId: p.id })),
          });
        }
        // Revoke active tokens for users holding this role so permission changes apply immediately
        const holders = await tx.userRole.findMany({
          where: { roleId: id },
          select: { userId: true },
        });
        if (holders.length > 0) {
          await tx.user.updateMany({
            where: { id: { in: holders.map((h) => h.userId) } },
            data: { tokenVersion: { increment: 1 } },
          });
        }
      }

      return tx.role.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
        },
        include: { permissions: { include: { permission: true } } },
      });
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ROLE_UPDATED',
      entityType: 'role',
      entityId: id,
      metadata: { name, permissionKeys },
    });

    res.json({
      role: {
        id: updated.id,
        name: updated.name,
        description: updated.description,
        isSystemRole: updated.isSystemRole,
        permissions: updated.permissions.map((p) => p.permission.key),
      },
    });
  }
);

usersRouter.delete(
  '/users/:id/overrides/:permissionKey',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const permissionKey = paramStr(req.params.permissionKey);
    const perm = await prisma.permission.findUnique({ where: { key: permissionKey } });
    if (!perm) {
      res.status(404).json({ error: 'Permission key not found' });
      return;
    }

    await prisma.userPermissionOverride.deleteMany({
      where: { userId: id, permissionId: perm.id },
    });
    await prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'PERMISSION_OVERRIDE_REMOVED',
      entityType: 'user',
      entityId: id,
      metadata: { permissionKey },
    });

    disconnectUser(id);
    res.json({ ok: true });
  }
);

usersRouter.delete(
  '/roles/:id',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const role = await prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    if (role.isSystemRole) {
      res.status(400).json({ error: 'System roles cannot be deleted' });
      return;
    }
    if (role._count.users > 0) {
      res.status(409).json({ error: 'Role is assigned to one or more users' });
      return;
    }

    await prisma.role.delete({ where: { id } });
    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ROLE_DELETED',
      entityType: 'role',
      entityId: id,
      metadata: { name: role.name },
    });
    res.json({ ok: true });
  }
);

usersRouter.get('/audit-logs', requirePermission(PERMISSIONS.AUDIT_READ), async (_req, res) => {
  const logs = await prisma.activityLog.findMany({
    include: {
      user: { select: { id: true, name: true, identifier: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  res.json({ logs });
});

