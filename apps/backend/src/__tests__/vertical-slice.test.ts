import 'dotenv/config';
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

    // Log in as Tailor & Delivery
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

  it('5. Administrator creates a customer and order with a garment & measurement snapshot', async () => {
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
            },
          },
        ],
      });
    expect(orderRes.status).toBe(201);
    orderId = orderRes.body.order.id;
    garmentId = orderRes.body.order.garments[0].id;
    taskId = orderRes.body.order.garments[0].tasks[0].id;
  });

  it('4 & 6. Tailor sees shared queue and marks production complete', async () => {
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

  it('8-9. Administrator assigns delivery dispatch; Delivery person collects, starts, and completes it', async () => {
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

    const assignedRes = await request(app)
      .get('/api/v1/deliveries/assigned')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(assignedRes.status).toBe(200);
    expect(assignedRes.body.deliveries.some((d: { id: string }) => d.id === deliveryId)).toBe(true);

    const collectRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/collect`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.delivery.status).toBe('COLLECTED');

    const startRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/start`)
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.delivery.status).toBe('OUT_FOR_DELIVERY');

    const completeRes = await request(app)
      .post(`/api/v1/deliveries/${deliveryId}/complete`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ recipientName: 'Wanjiku Mwangi', notes: 'Handed over in garment bag' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.delivery.status).toBe('DELIVERED');
  });

  it('10. Delivery account CANNOT access measurements, production queue, or payments', async () => {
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

    const repRes = await request(app)
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(repRes.status).toBe(403);
  });

  it('12. Calendar & Reports summary return accurate workshop data for Admin', async () => {
    const calRes = await request(app)
      .get('/api/v1/calendar')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(calRes.status).toBe(200);
    expect(Array.isArray(calRes.body.events)).toBe(true);

    const repRes = await request(app)
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(repRes.status).toBe(200);
    expect(repRes.body.summary.totalOrders).toBeGreaterThanOrEqual(1);
  });

  it('11. Desktop offline sync push is idempotent and avoids duplicates', async () => {
    const operationId = randomUUID();
    const offlineCustomerId = randomUUID();
    const payload = {
      deviceId: 'win-laptop-admin-01',
      operations: [
        {
          operationId,
          deviceId: 'win-laptop-admin-01',
          entityType: 'customer',
          entityId: offlineCustomerId,
          operation: 'CREATE',
          payload: { name: 'Njeri Offline', phone: '+254700112233' },
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const firstPush = await request(app)
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(firstPush.status).toBe(200);
    expect(firstPush.body.results[0].status).toBe('ACCEPTED');

    // Retry the exact same operationId
    const secondPush = await request(app)
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(secondPush.status).toBe(200);
    expect(secondPush.body.results[0].status).toBe('DUPLICATE');
  });
});

