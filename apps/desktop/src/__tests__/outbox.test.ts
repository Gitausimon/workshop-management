import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { LocalWorkshopStore } = require('../../electron/ipc/localStore.cjs');

describe('Desktop SQLite LocalWorkshopStore & Outbox', () => {
  it('writes customer, order, task, and payment offline atomically and tracks sync state', async () => {
    const store = new LocalWorkshopStore(':memory:');
    await store.init();

    const { customer, operationId: custOpId } = store.createCustomerOffline({
      name: 'Wambui Offline',
      phone: '+254711000999',
      notes: 'Created while laptop offline',
    });

    const { order, operationId: orderOpId } = store.createOrderOffline({
      customerId: customer.id,
      customerDeadline: new Date().toISOString(),
      totalAmount: 9500,
      garments: [
        {
          garmentType: 'Kitenge Dress',
          quantity: 1,
          fulfilmentMethod: 'DELIVERY',
          measurementSnapshot: { units: 'cm', measurements: { bust: 90 } },
        },
      ],
    });

    const { operationId: taskOpId } = store.createTaskOffline({
      garmentId: order.garments[0].id,
      title: 'Beading work',
    });

    const { operationId: payOpId } = store.recordPaymentOffline({
      orderId: order.id,
      amount: 4000,
      method: 'MPESA',
      reference: 'QWE9988',
    });

    expect(store.listLocalCustomers()).toHaveLength(1);
    expect(store.listLocalOrders()).toHaveLength(1);
    expect(store.listLocalTasks()).toHaveLength(1);
    expect(store.listLocalPayments(order.id)).toHaveLength(1);

    const pending = store.listPendingOutbox();
    expect(pending.map((p: { operationId: string }) => p.operationId)).toEqual([
      custOpId,
      orderOpId,
      taskOpId,
      payOpId,
    ]);

    store.markOperationsSynced([custOpId, orderOpId, taskOpId]);
    store.markOperationsFailed([
      { operationId: payOpId, status: 'CONFLICT', errorMessage: 'Sample conflict' },
    ]);

    expect(store.listPendingOutbox()).toHaveLength(0);
    expect(store.listConflictOutbox()).toHaveLength(1);

    store.dismissOutboxOperation(payOpId);
    expect(store.listConflictOutbox()).toHaveLength(0);
  });

  it('applies pulled remote changes and updates last_synced_at', async () => {
    const store = new LocalWorkshopStore(':memory:');
    await store.init();

    const serverTime = new Date().toISOString();
    store.applyRemoteChanges({
      serverTime,
      changes: {
        customers: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Remote Customer',
            phone: '+254700000111',
            notes: null,
            version: 2,
            updatedAt: serverTime,
          },
        ],
        orders: [],
        tasks: [],
        payments: [],
      },
    });

    expect(store.getLastSyncedAt()).toBe(serverTime);
    expect(store.listLocalCustomers()).toHaveLength(1);
    expect(store.listLocalCustomers()[0].name).toBe('Remote Customer');
  });
});
