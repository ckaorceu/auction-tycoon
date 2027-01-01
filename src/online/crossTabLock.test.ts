import { describe, expect, it } from 'vitest';
import { withLeaseLock, type LeaseLockStore } from './crossTabLock';

class MemoryLeaseStore implements LeaseLockStore {
  private owner: string | null = null;
  private expiresAt = 0;

  async tryAcquire(owner: string, now: number, leaseMs: number): Promise<boolean> {
    if (this.owner && this.owner !== owner && this.expiresAt > now) return false;
    this.owner = owner;
    this.expiresAt = now + leaseMs;
    return true;
  }

  async renew(owner: string, now: number, leaseMs: number): Promise<boolean> {
    if (this.owner !== owner || this.expiresAt <= now) return false;
    this.expiresAt = now + leaseMs;
    return true;
  }

  async release(owner: string): Promise<void> {
    if (this.owner === owner) {
      this.owner = null;
      this.expiresAt = 0;
    }
  }
}

describe('IndexedDB lease lock coordinator', () => {
  it('serializes concurrent tab operations and releases the lease', async () => {
    const store = new MemoryLeaseStore();
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];

    await Promise.all(Array.from({ length: 8 }, (_, index) =>
      withLeaseLock(store, async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        order.push(index);
        active -= 1;
      }, { leaseMs: 500, heartbeatMs: 100, acquireTimeoutMs: 2_000, retryMs: 1 }),
    ));

    expect(maxActive).toBe(1);
    expect(order).toHaveLength(8);
    expect(new Set(order).size).toBe(8);
    await expect(withLeaseLock(store, () => 'released')).resolves.toBe('released');
  });

  it('releases the lease after an operation throws', async () => {
    const store = new MemoryLeaseStore();
    await expect(withLeaseLock(store, () => { throw new Error('write failed'); })).rejects.toThrow('write failed');
    await expect(withLeaseLock(store, () => 'next operation')).resolves.toBe('next operation');
  });

  it('fails closed when another owner holds a non-expiring lease', async () => {
    const store: LeaseLockStore = {
      tryAcquire: async () => false,
      renew: async () => false,
      release: async () => undefined,
    };
    await expect(withLeaseLock(store, () => 'unsafe', {
      acquireTimeoutMs: 5,
      retryMs: 1,
      leaseMs: 20,
    })).rejects.toThrow('获取超时');
  });
});
