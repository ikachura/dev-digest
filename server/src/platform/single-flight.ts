/**
 * Collapse concurrent calls for the same key into one: while a call for `key` is
 * in flight, later `run(key, …)` calls get the same promise instead of starting
 * another. The entry is removed when the promise settles (resolve or reject), so
 * the next call after that runs `fn` again — this is de-duplication, not a cache.
 * Process-local: share one instance (e.g. module level) between the callers.
 */
export class SingleFlight<K, V> {
  private readonly inFlight = new Map<K, Promise<V>>();

  /** Whether a call for `key` is running now. */
  has(key: K): boolean {
    return this.inFlight.has(key);
  }

  run(key: K, fn: () => Promise<V>): Promise<V> {
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    let promise: Promise<V>;
    try {
      promise = fn();
    } catch (err) {
      return Promise.reject(err);
    }
    const tracked = promise.finally(() => {
      if (this.inFlight.get(key) === tracked) this.inFlight.delete(key);
    });
    this.inFlight.set(key, tracked);
    return tracked;
  }
}
