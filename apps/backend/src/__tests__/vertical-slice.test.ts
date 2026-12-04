import '../utils/env.js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { prisma } from '../utils/prisma.js';
import { seedDatabase } from '../utils/seed.js';

const app = createApp();

describe('Section 15 Vertical Slice: Order-to-Delivery, RBAC Isolation & Offline Sync', () => {
  let adminToken = '';
  let tailorToken = '';
  let deliveryToken = '';
  let deliveryUserId = '';
  let customerId = '';
  let orderId = '';
  let garmentId = '';
  let taskId = '';
  let deliveryId = '';
  let attachmentId = '';

  beforeAll(async () => {
    await seedDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('1. Administrator logs in', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      identifier: process.env.SEED_ADMIN_IDENTIFIER || 'admin@stylesbygathoni.com',
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin123!',
    });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.roles).toContain('Administrator');
    adminToken = res.body.token;
  });

  it('2-3. Administrator creates Tailor and Delivery accounts with roles', async () => {
    const rolesRes = await request(app)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rolesRes.status).toBe(200);

    const tailorRole = rolesRes.body.roles.find((r: { name: string }) => r.name === 'Tailor');
    const deliveryRole = rolesRes.body.roles.find((r: { name: string }) => r.name === 'Delivery');
    expect(tailorRole).toBeTruthy();
    expect(deliveryRole).toBeTruthy();

    const suffix = randomUUID().slice(0, 8);
    const tailorRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Amina Tailor',
        identifier: `amina.${suffix}@stylesbygathoni.com`,
        password: 'Password123!',
        roleIds: [tailorRole.id],
      });
    expect(tailorRes.status).toBe(201);

    const deliveryRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Brian Delivery',
        identifier: `brian.${suffix}@stylesbygathoni.com`,
        password: 'Password123!',
        roleIds: [deliveryRole.id],
      });
    expect(deliveryRes.status).toBe(201);
    deliveryUserId = deliveryRes.body.user.id;

    const tLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: `amina.${suffix}@stylesbygathoni.com`,
      password: 'Password123!',
    });
    expect(tLogin.status).toBe(200);
    tailorToken = tLogin.body.token;

    const dLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: `brian.${suffix}@stylesbygathoni.com`,
      password: 'Password123!',
    });
    expect(dLogin.status).toBe(200);
    deliveryToken = dLogin.body.token;
  });

  it('5. Administrator creates & updates a customer, saves measurement profile, and creates an order', async () => {
    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Wanjiku Mwangi',
        phone: '+254712345678',
        notes: 'Prefers fitted waist',
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.customer.id;

    const patchCust = await request(app)
      .patch(`/api/v1/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Prefers fitted waist and silk lining', version: 1 });
    expect(patchCust.status).toBe(200);
    expect(patchCust.body.customer.version).toBe(2);

    const profRes = await request(app)
      .post(`/api/v1/customers/${customerId}/measurements`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        garmentType: 'Bespoke Evening Gown',
        units: 'cm',
        measurements: { bust: 90, waist: 70, hips: 96 },
      });
    expect(profRes.status).toBe(201);

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerId,
        customerDeadline: new Date(Date.now() + 7 * 86400_000).toISOString(),
        totalAmount: 15000,
        garments: [
          {
            garmentType: 'Bespoke Evening Gown',
            quantity: 1,
            designNotes: 'Emerald silk with satin lapel',
            fulfilmentMethod: 'DELIVERY',
            measurementSnapshot: {
              units: 'cm',
              measurements: { bust: 90, waist: 70, hips: 96, length: 145 },
              sourceProfileVersion: 1,
            },
          },
        ],
      });
    expect(orderRes.status).toBe(201);
    orderId = orderRes.body.order.id;
    garmentId = orderRes.body.order.garments[0].id;
    taskId = orderRes.body.order.garments[0].tasks[0].id;
  });

  it('uploads a garment reference attachment and blocks Delivery from reading it', async () => {
    const uploadRes = await request(app)
      .post(`/api/v1/attachments/garment/${garmentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('fake-png-bytes'), {
        filename: 'sketch.png',
        contentType: 'image/png',
      });
    expect(uploadRes.status).toBe(201);
    attachmentId = uploadRes.body.attachment.id;

    const adminList = await request(app)
      .get(`/api/v1/attachments/garment/${garmentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.attachments).toHaveLength(1);

    const deliveryBlocked = await request(app)
      .get(`/api/v1/attachments/file/${attachmentId}`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(deliveryBlocked.status).toBe(403);
  });

  it('4 & 6. Tailor sees shared queue, records task events, and marks production complete', async () => {
    const queueRes = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${tailorToken}`);
    expect(queueRes.status).toBe(200);
    const task = queueRes.body.tasks.find((t: { id: string }) => t.id === taskId);
    expect(task).toBeTruthy();

    const updateRes = await request(app)
      .patch(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tailorToken}`)
      .send({ status: 'COMPLETED', notes: 'Stitching and pressing finished' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.task.status).toBe('COMPLETED');

    const eventsRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/events`)
      .set('Authorization', `Bearer ${tailorToken}`);
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.body.events.length).toBeGreaterThanOrEqual(1);
  });

  it('7. Administrator performs quality check and passes the garment', async () => {
    const qcRes = await request(app)
      .post(`/api/v1/garments/${garmentId}/quality-checks`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ result: 'PASSED', notes: 'Clean seams, accurate measurements' });
    expect(qcRes.status).toBe(201);
    expect(qcRes.body.garment.qualityStatus).toBe('PASSED');
    expect(qcRes.body.garment.fulfilmentStatus).toBe('READY');
  });

  it('8-9. Delivery fails, gets reassigned, and completes with persisted notifications', async () => {
    const dispatchRes = await request(app)
      .post('/api/v1/deliveries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        assignedTo: deliveryUserId,
        customerNameSnapshot: 'Wanjiku Mwangi',
        customerPhoneSnapshot: '+254712345678',
        deliveryAddress: 'Kilimani, Nairobi',
        deliveryNotes: 'Call on arrival at gate',
        items: [{ garmentId, quantity: 1 }],
      });
    expect(dispatchRes.status).toBe(201);
    deliveryId = dispatchRes.body.delivery.id;

    // Rider receives persisted notification
    const dNotifs = await request(app)
      .get('/api/v1/notifications?unread=true')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(dNotifs.status).toBe(200);
    expect(dNotifs.body.unreadCount).toBeGreaterThanOrEqual(1);

    // Rider marks delivery failed, Admin reassigns
    const failRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/failed`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ reason: 'Customer not at home' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.delivery.status).toBe('FAILED');

    const reassignRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        assignedTo: deliveryUserId,
        deliveryAddress: 'Kilimani, Yaya Gate 2',
      });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.delivery.status).toBe('ASSIGNED');

    const collectRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/collect`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(collectRes.status).toBe(200);

    const startRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/start`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(startRes.status).toBe(200);

    const completeRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/complete`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ recipientName: 'Wanjiku Mwangi', notes: 'Handed over in garment bag' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.delivery.status).toBe('DELIVERED');
  });

  it('10. Delivery account CANNOT access measurements, production queue, payments, or audit logs', async () => {
    const measRes = await request(app)
      .get(`/api/v1/customers/${customerId}/measurements`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(measRes.status).toBe(403);

    const queueRes = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(queueRes.status).toBe(403);

    const payRes = await request(app)
      .get(`/api/v1/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(payRes.status).toBe(403);

    const auditRes = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(auditRes.status).toBe(403);
  });

  it('11-12. Audit logs, Calendar, Reports, and expanded offline sync (customer/order/payment + conflicts)', async () => {
    const auditAdmin = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditAdmin.status).toBe(200);
    expect(auditAdmin.body.logs.length).toBeGreaterThanOrEqual(1);

    const calRes = await request(app)
      .get('/api/v1/calendar')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(calRes.status).toBe(200);

    const repRes = await request(app)
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(repRes.status).toBe(200);

    const opCustomer = randomUUID();
    const offlineCustomerId = randomUUID();
    const opOrder = randomUUID();
    const offlineOrderId = randomUUID();
    const opPayment = randomUUID();
    const offlinePaymentId = randomUUID();
    const opConflict = randomUUID();

    const syncPayload = {
      deviceId: 'win-laptop-admin-01',
      operations: [
        {
          operationId: opCustomer,
          deviceId: 'win-laptop-admin-01',
          entityType: 'customer',
          entityId: offlineCustomerId,
          operation: 'CREATE',
          payload: { name: 'Njeri Offline', phone: '+254700112233' },
          createdAt: new Date().toISOString(),
        },
        {
          operationId: opOrder,
          deviceId: 'win-laptop-admin-01',
          entityType: 'order',
          entityId: offlineOrderId,
          operation: 'CREATE',
          payload: {
            customerId: offlineCustomerId,
            customerDeadline: new Date(Date.now() + 5 * 86400_000).toISOString(),
            totalAmount: 7500,
            garments: [
              {
                garmentType: 'Linen Blazer',
                quantity: 1,
                fulfilmentMethod: 'COLLECTION',
                measurementSnapshot: { units: 'cm', measurements: { chest: 94 } },
              },
            ],
          },
          createdAt: new Date().toISOString(),
        },
        {
          operationId: opPayment,
          deviceId: 'win-laptop-admin-01',
          entityType: 'payment',
          entityId: offlinePaymentId,
          operation: 'CREATE',
          payload: {
            orderId: offlineOrderId,
            amount: 3000,
            method: 'MPESA',
            reference: 'SYNCMPESA1',
          },
          createdAt: new Date().toISOString(),
        },
        {
          operationId: opConflict,
          deviceId: 'win-laptop-admin-01',
          entityType: 'customer',
          entityId: customerId,
          operation: 'UPDATE',
          expectedVersion: 1, // Server is already at version 2
          payload: { name: 'Stale Offline Name' },
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const pushRes = await request(app)
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(syncPayload);
    expect(pushRes.status).toBe(200);
    expect(pushRes.body.results[0].status).toBe('ACCEPTED');
    expect(pushRes.body.results[1].status).toBe('ACCEPTED');
    expect(pushRes.body.results[2].status).toBe('ACCEPTED');
    expect(pushRes.body.results[3].status).toBe('CONFLICT');

    // Retry first op -> DUPLICATE
    const retryRes = await request(app)
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'win-laptop-admin-01',
        operations: [syncPayload.operations[0]],
      });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.results[0].status).toBe('DUPLICATE');

    const pullRes = await request(app)
      .get('/api/v1/sync/changes')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pullRes.status).toBe(200);
    expect(pullRes.body.changes.customers.length).toBeGreaterThanOrEqual(1);
    expect(pullRes.body.changes.orders.length).toBeGreaterThanOrEqual(1);
  });
});
