import { Router } from 'express';
import { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  createCustomerSchema,
  createMeasurementProfileSchema,
  updateCustomerSchema,
  updateMeasurementProfileSchema,
} from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

export const customersRouter = Router();
customersRouter.use(requireAuth);

customersRouter.get('/', requirePermission(PERMISSIONS.CUSTOMERS_READ), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const customers = await prisma.customer.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
          ],
        }
      : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  res.json({ customers });
});

customersRouter.post(
  '/',
  requirePermission(PERMISSIONS.CUSTOMERS_WRITE),
  validateBody(createCustomerSchema),
  async (req, res) => {
    const { id, name, phone, notes } = req.body;
    const customer = await prisma.customer.create({
      data: {
        ...(id ? { id } : {}),
        name,
        phone,
        notes,
        createdById: req.authUser!.id,
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'CUSTOMER_CREATED',
      entityType: 'customer',
      entityId: customer.id,
    });

    res.status(201).json({ customer });
  }
);

customersRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.CUSTOMERS_WRITE),
  validateBody(updateCustomerSchema),
  async (req, res) => {
    const id = paramStr(req.params.id);
    const { name, phone, notes, version } = req.body;

    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({
        error: 'Customer was updated by someone else. Refresh and try again.',
        currentVersion: existing.version,
      });
      return;
    }

    const customer = await prisma.customer.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(notes !== undefined ? { notes } : {}),
        version: { increment: 1 },
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: customer.id,
    });

    res.json({ customer });
  }
);

customersRouter.get('/:id', requirePermission(PERMISSIONS.CUSTOMERS_READ), async (req, res) => {
  const canViewMeasurements = req.authUser!.permissions.has(PERMISSIONS.MEASUREMENTS_READ);

  const customer = await prisma.customer.findUnique({
    where: { id: paramStr(req.params.id) },
    include: {
      measurementProfiles: canViewMeasurements,
      orders: {
        select: {
          id: true,
          status: true,
          customerDeadline: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!customer) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  res.json({ customer });
});

customersRouter.get(
  '/:id/measurements',
  requirePermission(PERMISSIONS.MEASUREMENTS_READ),
  async (req, res) => {
    const profiles = await prisma.measurementProfile.findMany({
      where: { customerId: paramStr(req.params.id) },
      orderBy: [{ garmentType: 'asc' }, { version: 'desc' }],
    });
    res.json({ measurements: profiles });
  }
);

customersRouter.post(
  '/:id/measurements',
  requirePermission(PERMISSIONS.MEASUREMENTS_WRITE),
  validateBody(createMeasurementProfileSchema),
  async (req, res) => {
    const customerId = paramStr(req.params.id);
    const { id, garmentType, units, measurements } = req.body;

    const latest = await prisma.measurementProfile.findFirst({
      where: { customerId, garmentType },
      orderBy: { version: 'desc' },
    });

    const profile = await prisma.measurementProfile.create({
      data: {
        ...(id ? { id } : {}),
        customerId,
        garmentType,
        units,
        measurements: measurements as Prisma.InputJsonValue,
        version: (latest?.version ?? 0) + 1,
      },
    });

    res.status(201).json({ measurementProfile: profile });
  }
);

customersRouter.patch(
  '/:customerId/measurements/:id',
  requirePermission(PERMISSIONS.MEASUREMENTS_WRITE),
  validateBody(updateMeasurementProfileSchema),
  async (req, res) => {
    const customerId = paramStr(req.params.customerId);
    const id = paramStr(req.params.id);
    const { garmentType, units, measurements, version } = req.body;

    const existing = await prisma.measurementProfile.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Measurement profile not found' });
      return;
    }
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({
        error: 'Measurement profile was updated by someone else. Refresh and try again.',
        currentVersion: existing.version,
      });
      return;
    }

    const profile = await prisma.measurementProfile.update({
      where: { id },
      data: {
        ...(garmentType !== undefined ? { garmentType } : {}),
        ...(units !== undefined ? { units } : {}),
        ...(measurements !== undefined ? { measurements: measurements as Prisma.InputJsonValue } : {}),
        version: { increment: 1 },
      },
    });

    res.json({ measurementProfile: profile });
  }
);

customersRouter.delete(
  '/:customerId/measurements/:id',
  requirePermission(PERMISSIONS.MEASUREMENTS_WRITE),
  async (req, res) => {
    const customerId = paramStr(req.params.customerId);
    const id = paramStr(req.params.id);

    await prisma.measurementProfile.deleteMany({
      where: { id, customerId },
    });

    res.status(204).end();
  }
);

customersRouter.patch(
  '/measurements/:profileId',
  requirePermission(PERMISSIONS.MEASUREMENTS_WRITE),
  validateBody(updateMeasurementProfileSchema),
  async (req, res) => {
    const id = paramStr(req.params.profileId);
    const existing = await prisma.measurementProfile.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Measurement profile not found' });
      return;
    }

    const { garmentType, units, measurements, version } = req.body;
    if (version !== undefined && existing.version !== version) {
      res.status(409).json({
        error: 'Measurement profile was updated by someone else.',
        currentVersion: existing.version,
      });
      return;
    }

    const profile = await prisma.measurementProfile.update({
      where: { id },
      data: {
        ...(garmentType !== undefined ? { garmentType } : {}),
        ...(units !== undefined ? { units } : {}),
        ...(measurements !== undefined ? { measurements: measurements as Prisma.InputJsonValue } : {}),
        version: { increment: 1 },
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'MEASUREMENTS_UPDATED',
      entityType: 'measurement_profile',
      entityId: id,
      metadata: { customerId: existing.customerId },
    });

    res.json({ measurementProfile: profile });
  }
);

customersRouter.delete(
  '/measurements/:profileId',
  requirePermission(PERMISSIONS.MEASUREMENTS_WRITE),
  async (req, res) => {
    const id = paramStr(req.params.profileId);
    const existing = await prisma.measurementProfile.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Measurement profile not found' });
      return;
    }

    await prisma.measurementProfile.delete({ where: { id } });
    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'MEASUREMENTS_DELETED',
      entityType: 'measurement_profile',
      entityId: id,
      metadata: { customerId: existing.customerId },
    });
    res.json({ ok: true });
  }
);

