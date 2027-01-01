/**
 * IndexedDB-backed cross-tab mutex for browsers without the Web Locks API.
 * Read/write transactions on one object store are serialized by the browser,
 * so claiming this lease is atomic across tabs (unlike a localStorage read/write lock).
 */

export interface LeaseLockStore {
  tryAcquire(owner: string, now: number, leaseMs: number): Promise<boolean>;
  renew(owner: string, now: number, leaseMs: number): Promise<boolean>;
  release(owner: string): Promise<void>;
}

export interface LeaseLockOptions {
  leaseMs?: number;
  acquireTimeoutMs?: number;
  retryMs?: number;
  heartbeatMs?: number;
}

const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_ACQUIRE_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_MS = 25;

function makeOwnerId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Use a non-security identifier only; lock ownership is protected by IndexedDB transactions.
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Runs fn while holding an atomically acquired lease; suitable for localStorage read/modify/write sections. */
export async function withLeaseLock<T>(
  store: LeaseLockStore,
  fn: () => T | Promise<T>,
  options: LeaseLockOptions = {},
): Promise<T> {
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const timeoutMs = options.acquireTimeoutMs ?? DEFAULT_ACQUIRE_TIMEOUT_MS;
  const retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
  const heartbeatMs = options.heartbeatMs ?? Math.max(1000, Math.floor(leaseMs / 3));
  const owner = makeOwnerId();
  const deadline = Date.now() + timeoutMs;

  let acquired = false;
  while (Date.now() <= deadline) {
    if (await store.tryAcquire(owner, Date.now(), leaseMs)) {
      acquired = true;
      break;
    }
    await delay(retryMs);
  }
  if (!acquired) {
    throw new Error('本地多标签数据锁获取超时，请关闭重复标签页后重试');
  }

  let leaseLost = false;
  const heartbeat = setInterval(() => {
    void store.renew(owner, Date.now(), leaseMs)
      .then((renewed) => { if (!renewed) leaseLost = true; })
      .catch(() => { leaseLost = true; });
  }, heartbeatMs);

  try {
    const result = await fn();
    if (leaseLost) {
      throw new Error('本地多标签数据锁已失效，本次操作未确认完成，请刷新后检查状态');
    }
    return result;
  } finally {
    clearInterval(heartbeat);
    await store.release(owner).catch(() => undefined);
  }
}

interface LeaseRecord {
  owner: string;
  expiresAt: number;
}

const DATABASE_NAME = 'auction-mp-local-demo-locks-v1';
const STORE_NAME = 'leases';
const LOCK_KEY = 'repository';

class IndexedDbLeaseLockStore implements LeaseLockStore {
  private dbPromise: Promise<IDBDatabase>;

  constructor(factory: IDBFactory) {
    this.dbPromise = new Promise((resolve, reject) => {
      const request = factory.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error('无法打开本地多标签锁数据库'));
      request.onblocked = () => reject(new Error('本地多标签锁数据库被其他标签页阻塞，请刷新后重试'));
    });
  }

  private async updateLease<T>(update: (current: LeaseRecord | undefined, store: IDBObjectStore) => T): Promise<T> {
    const db = await this.dbPromise;
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const objectStore = tx.objectStore(STORE_NAME);
      let value!: T;
      const request = objectStore.get(LOCK_KEY);
      request.onsuccess = () => {
        try {
          value = update(request.result as LeaseRecord | undefined, objectStore);
        } catch (error) {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          reject(error);
        }
      };
      request.onerror = () => reject(request.error ?? new Error('读取本地多标签锁失败'));
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error ?? new Error('更新本地多标签锁失败'));
      tx.onabort = () => reject(tx.error ?? new Error('本地多标签锁事务已中止'));
    });
  }

  tryAcquire(owner: string, now: number, leaseMs: number): Promise<boolean> {
    return this.updateLease((current, store) => {
      if (current && current.owner !== owner && current.expiresAt > now) return false;
      store.put({ owner, expiresAt: now + leaseMs } satisfies LeaseRecord, LOCK_KEY);
      return true;
    });
  }

  renew(owner: string, now: number, leaseMs: number): Promise<boolean> {
    return this.updateLease((current, store) => {
      if (!current || current.owner !== owner || current.expiresAt <= now) return false;
      store.put({ owner, expiresAt: now + leaseMs } satisfies LeaseRecord, LOCK_KEY);
      return true;
    });
  }

  release(owner: string): Promise<void> {
    return this.updateLease((current, store) => {
      if (current?.owner === owner) store.delete(LOCK_KEY);
    });
  }
}

let fallbackStore: IndexedDbLeaseLockStore | null = null;

/** Safe fallback used when navigator.locks is unavailable; fails closed if IndexedDB is unavailable. */
export function withIndexedDbLeaseLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const factory = globalThis.indexedDB;
  if (!factory) {
    return Promise.reject(new Error('当前浏览器不支持 Web Locks 或 IndexedDB，已停止本地多标签写入以避免数据损坏'));
  }
  fallbackStore ??= new IndexedDbLeaseLockStore(factory);
  return withLeaseLock(fallbackStore, fn);
}
