import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import {
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  SYSTEM_ROLES,
} from '@workshop/shared';

const prisma = new PrismaClient();

export async function seedDatabase() {
  for (const key of ALL_PERMISSION_KEYS) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: {
        key,
        description: `Permission: ${key}`,
      },
    });
  }

  const allPermissions = await prisma.permission.findMany();
  const permByKey = new Map(allPermissions.map((p) => [p.key, p.id]));

  const roleEntries = [
    { name: SYSTEM_ROLES.ADMIN, description: 'Full workshop administrator access' },
    { name: SYSTEM_ROLES.TAILOR, description: 'Production tasks, garments, and order intake' },
    { name: SYSTEM_ROLES.DELIVERY, description: 'Restricted assigned delivery workflow only' },
  ];

  for (const r of roleEntries) {
    const role = await prisma.role.upsert({
      where: { name: r.name },
      update: { description: r.description, isSystemRole: true },
      create: { name: r.name, description: r.description, isSystemRole: true },
    });

    const targetKeys = DEFAULT_ROLE_PERMISSIONS[r.name] ?? [];
    for (const key of targetKeys) {
      const permissionId = permByKey.get(key);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }

  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { name: SYSTEM_ROLES.ADMIN },
  });

  const adminIdentifier = process.env.SEED_ADMIN_IDENTIFIER || 'admin@stylesbygathoni.com';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin123!';
  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const adminUser = await prisma.user.upsert({
    where: { identifier: adminIdentifier },
    update: {},
    create: {
      name: 'Gathoni (Administrator)',
      identifier: adminIdentifier,
      passwordHash,
      active: true,
    },
  });

  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: adminRole.id } },
    update: {},
    create: { userId: adminUser.id, roleId: adminRole.id },
  });

  return { adminUserId: adminUser.id };
}

