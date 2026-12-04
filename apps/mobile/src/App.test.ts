import { beforeEach, describe, expect, it } from 'vitest';
import { enqueueMutation, listOfflineMutations } from './services/offlineQueue.js';

describe('mobile offline mutation queue', () => {
  beforeEach(() => localStorage.clear());

  it('persists task and delivery mutations across PWA state', () => {
    enqueueMutation('PATCH', '/tasks/task-1', { status: 'PAUSED' });
    enqueueMutation('POST', '/deliveries/delivery-1/failed', { reason: 'Recipient unavailable' });

    const queued = listOfflineMutations();
    expect(queued).toHaveLength(2);
    expect(queued[0].path).toBe('/tasks/task-1');
    expect(queued[1].path).toBe('/deliveries/delivery-1/failed');
  });
});
