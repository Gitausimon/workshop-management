import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { PERMISSIONS, attachmentEntityTypeSchema, uuidSchema } from '@workshop/shared';
import { prisma } from '../utils/prisma.js';
import { paramStr } from '../utils/params.js';
import { recordAuditLog } from '../utils/audit.js';
import { requireAuth, type AuthUser } from '../middleware/auth.js';
import { deleteObject, getObjectBuffer, putObject } from '../services/storage.js';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Allowed: JPEG, PNG, WebP, PDF'));
      return;
    }
    cb(null, true);
  },
});

export const attachmentsRouter = Router();
attachmentsRouter.use(requireAuth);

async function authorizeEntityAccess(
  authUser: AuthUser,
  entityType: 'garment' | 'order' | 'delivery',
  entityId: string,
  mode: 'read' | 'write'
): Promise<{ status: number; error: string } | null> {
  if (entityType === 'garment' || entityType === 'order') {
    const required = mode === 'read' ? PERMISSIONS.ORDERS_READ : PERMISSIONS.ORDERS_CREATE;
    const hasUpdate = mode === 'write' && authUser.permissions.has(PERMISSIONS.ORDERS_UPDATE);
    if (!authUser.permissions.has(required) && !hasUpdate) {
      return { status: 403, error: 'Forbidden: missing order/garment permission' };
    }
    const exists =
      entityType === 'order'
        ? await prisma.order.findUnique({ where: { id: entityId }, select: { id: true } })
        : await prisma.garment.findUnique({ where: { id: entityId }, select: { id: true } });
    if (!exists) return { status: 404, error: `${entityType} not found` };
    return null;
  }

  // Delivery attachments (proof of delivery)
  const isAdmin = authUser.permissions.has(PERMISSIONS.DELIVERIES_MANAGE);
  const canRead = authUser.permissions.has(PERMISSIONS.DELIVERIES_ASSIGNED_READ);
  const canWrite = authUser.permissions.has(PERMISSIONS.DELIVERIES_UPDATE_STATUS);
  if (!isAdmin && ((mode === 'read' && !canRead) || (mode === 'write' && !canWrite))) {
    return { status: 403, error: 'Forbidden: missing delivery permission' };
  }
  const delivery = await prisma.delivery.findUnique({
    where: { id: entityId },
    select: { id: true, assignedToId: true },
  });
  if (!delivery) return { status: 404, error: 'Delivery not found' };
  if (!isAdmin && delivery.assignedToId !== authUser.id) {
    return { status: 403, error: 'Forbidden: delivery is not assigned to you' };
  }
  return null;
}

attachmentsRouter.get('/file/:id', async (req, res) => {
  const id = paramStr(req.params.id);
  const attachment = await prisma.attachment.findUnique({ where: { id } });
  if (!attachment) {
    res.status(404).json({ error: 'Attachment not found' });
    return;
  }

  const typeParsed = attachmentEntityTypeSchema.safeParse(attachment.entityType);
  if (!typeParsed.success) {
    res.status(403).json({ error: 'Forbidden: attachment entity type is not accessible' });
    return;
  }

  const authError = await authorizeEntityAccess(req.authUser!, typeParsed.data, attachment.entityId, 'read');
  if (authError) {
    res.status(authError.status).json({ error: authError.error });
    return;
  }

  const buffer = await getObjectBuffer(attachment.storageKey);
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${attachment.fileName.replace(/"/g, '')}"`);
  res.send(buffer);
});

attachmentsRouter.get('/:entityType/:entityId', async (req, res) => {
  const typeParsed = attachmentEntityTypeSchema.safeParse(req.params.entityType);
  const idParsed = uuidSchema.safeParse(req.params.entityId);
  if (!typeParsed.success || !idParsed.success) {
    res.status(400).json({ error: 'Invalid entityType or entityId' });
    return;
  }

  const authError = await authorizeEntityAccess(
    req.authUser!,
    typeParsed.data,
    idParsed.data,
    'read'
  );
  if (authError) {
    res.status(authError.status).json({ error: authError.error });
    return;
  }

  const attachments = await prisma.attachment.findMany({
    where: { entityType: typeParsed.data, entityId: idParsed.data },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      entityType: true,
      entityId: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true,
      uploadedBy: { select: { id: true, name: true } },
    },
  });

  res.json({ attachments });
});

attachmentsRouter.post(
  '/:entityType/:entityId',
  upload.single('file'),
  async (req, res) => {
    const typeParsed = attachmentEntityTypeSchema.safeParse(req.params.entityType);
    const idParsed = uuidSchema.safeParse(req.params.entityId);
    if (!typeParsed.success || !idParsed.success) {
      res.status(400).json({ error: 'Invalid entityType or entityId' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'File is required (field name: "file")' });
      return;
    }

    const authError = await authorizeEntityAccess(
      req.authUser!,
      typeParsed.data,
      idParsed.data,
      'write'
    );
    if (authError) {
      res.status(authError.status).json({ error: authError.error });
      return;
    }

    const ext = path.extname(req.file.originalname) || '.bin';
    const { storageKey } = await putObject({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      extension: ext,
    });

    const attachment = await prisma.attachment.create({
      data: {
        entityType: typeParsed.data,
        entityId: idParsed.data,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        storageKey,
        uploadedById: req.authUser!.id,
      },
      select: {
        id: true,
        entityType: true,
        entityId: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });

    await recordAuditLog({
      userId: req.authUser!.id,
      action: 'ATTACHMENT_UPLOADED',
      entityType: typeParsed.data,
      entityId: idParsed.data,
      metadata: { attachmentId: attachment.id, fileName: attachment.fileName },
    });

    res.status(201).json({ attachment });
  }
);

attachmentsRouter.delete('/:id', async (req, res) => {
  const id = paramStr(req.params.id);
  const attachment = await prisma.attachment.findUnique({ where: { id } });
  if (!attachment) {
    res.status(404).json({ error: 'Attachment not found' });
    return;
  }

  const isDelivery = attachment.entityType === 'delivery';
  const required = isDelivery ? PERMISSIONS.DELIVERIES_MANAGE : PERMISSIONS.ORDERS_UPDATE;
  if (!req.authUser!.permissions.has(required)) {
    res.status(403).json({ error: 'Forbidden: missing delete attachment permission' });
    return;
  }

  await prisma.attachment.delete({ where: { id } });
  await deleteObject(attachment.storageKey);
  res.json({ ok: true });
});

