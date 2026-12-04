import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  SYSTEM_ROLES,
  createOrderSchema,
  reassignDeliverySchema,
  updateCustomerSchema,
  updateOrderSchema,
} from '../index.js';

describe('@workshop/shared RBAC & Schemas', () => {
  it('excludes payments, measurements, and production queue from Delivery role', () => {
    const deliveryPerms = DEFAULT_ROLE_PERMISSIONS[SYSTEM_ROLES.DELIVERY];
    expect(deliveryPerms).toContain(PERMISSIONS.DELIVERIES_ASSIGNED_READ);
    expect(deliveryPerms).not.toContain(PERMISSIONS.PAYMENTS_READ);
    expect(deliveryPerms).not.toContain(PERMISSIONS.MEASUREMENTS_READ);
    expect(deliveryPerms).not.toContain(PERMISSIONS.TASKS_QUEUE_READ);
  });

  it('validates an order with garment measurement snapshot', () => {
    const parsed = createOrderSchema.safeParse({
      customerId: '11111111-1111-4111-8111-111111111111',
      customerDeadline: new Date().toISOString(),
      totalAmount: 12000,
      garments: [
        {
          garmentType: 'Official Suit',
          quantity: 1,
          fulfilmentMethod: 'DELIVERY',
          measurementSnapshot: {
            units: 'cm',
            measurements: { chest: 98, waist: 82 },
          },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates customer, order update, and delivery reassign payloads', () => {
    expect(updateCustomerSchema.safeParse({ name: 'Njeri', version: 1 }).success).toBe(true);
    expect(updateOrderSchema.safeParse({ status: 'COMPLETED', version: 2 }).success).toBe(true);
    expect(
      reassignDeliverySchema.safeParse({
        assignedTo: '11111111-1111-4111-8111-111111111111',
        deliveryAddress: 'Westlands, Nairobi',
      }).success
    ).toBe(true);
  });
});
