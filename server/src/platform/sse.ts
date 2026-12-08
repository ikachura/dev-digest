import { EventEmitter } from 'node:events';
import type { RunEvent, RunEventKind } from '@devdigest/shared';

/**
 * SSE / run-log bus.
 *
 * During a run, events are pushed to an in-memory buffer and emitted live to
 * any SSE subscriber on `/runs/:id/events`. On completion the full log is
 * persisted as ONE document in `run_traces` (done by the service layer, not here).
 *
 * Event shape on the wire (SSE `data`): RunEvent (see @devdigest/shared).
 */

/** Wall-clock time-of-day (HH:MM:SS, local) stamped on each log line. */
function clockTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

/** How long a completed run's replay buffer stays in memory for late SSE
 *  subscribers before it is evicted (the persisted RunTrace is the durable copy). */
export const COMPLETED_RUN_TTL_MS = 60_000;

export class RunBus {
  constructor(private readonly completedTtlMs: number = COMPLETED_RUN_TTL_MS) {}

  private cleanupTimers = new Map<string, NodeJS.Timeout>();
  private emitters = new Map<string, EventEmitter>();
  private buffers = new Map<string, RunEvent[]>();
  private seq = new Map<string, number>();
  private completed = new Set<string>();
  private cancelled = new Set<string>();
  /** Runs with a live executor in THIS process (begin → complete). A run that is
   *  'running' in the DB but not here is orphaned (its process died). */
  private active = new Set<string>();

  /** Mark a run as executing in this process. Called when the run is created,
   *  before its background job starts. */
  begin(runId: string): void {
    this.active.add(runId);
    const prev = this.cleanupTimers.get(runId);
    if (prev) clearTimeout(prev);
    this.cleanupTimers.delete(runId);
  }

  /** Whether a live executor in this process still owns the run. */
  isActive(runId: string): boolean {
    return this.active.has(runId);
  }

  /** Request cancellation of an in-flight run. The runner checks `isCancelled`
   *  at its next checkpoint (between map-reduce files) and stops. */
  cancel(runId: string): void {
    this.cancelled.add(runId);
  }

  /** Whether cancellation has been requested for a run. */
  isCancelled(runId: string): boolean {
    return this.cancelled.has(runId);
  }

  private emitterFor(runId: string): EventEmitter {
    let e = this.emitters.get(runId);
    if (!e) {
      e = new EventEmitter();
      e.setMaxListeners(50);
      this.emitters.set(runId, e);
      // Preserve any existing buffer/seq (e.g. a late subscriber after the run
      // completed must still be able to replay the buffered events).
      if (!this.buffers.has(runId)) this.buffers.set(runId, []);
      if (!this.seq.has(runId)) this.seq.set(runId, 0);
    }
    return e;
  }

  /** Publish a live event for a run. Returns the constructed RunEvent. */
  publish(runId: string, kind: RunEventKind, msg: string, data?: unknown): RunEvent {
    const e = this.emitterFor(runId);
    const next = (this.seq.get(runId) ?? 0) + 1;
    this.seq.set(runId, next);
    const event: RunEvent = { runId, seq: next, kind, msg, t: clockTime(), data };
    this.buffers.get(runId)!.push(event);
    e.emit('event', event);
    return event;
  }

  /** Like `subscribe`, but never creates state for a run the bus doesn't know
   *  (no buffer and no live executor — e.g. evicted between the route's state
   *  check and this call). Returns null in that case: the caller ends the stream. */
  subscribeIfKnown(runId: string, listener: (e: RunEvent) => void): (() => void) | null {
    if (!this.buffers.has(runId) && !this.active.has(runId)) return null;
    return this.subscribe(runId, listener);
  }

  /** Subscribe to live events. Replays any buffered events first. */
  subscribe(runId: string, listener: (e: RunEvent) => void): () => void {
    const e = this.emitterFor(runId);
    for (const buffered of this.buffers.get(runId) ?? []) listener(buffered);
    e.on('event', listener);
    return () => e.off('event', listener);
  }

  /** Whether the bus still holds an in-memory buffer for a run (live, or
   *  completed and not yet evicted). */
  hasBuffer(runId: string): boolean {
    return this.buffers.has(runId);
  }

  /** The full buffered log for a run (used to persist the trace on completion). */
  buffer(runId: string): RunEvent[] {
    return this.buffers.get(runId) ?? [];
  }

  /** End every SSE stream of a run (subscribers get `done`) WITHOUT releasing
   *  its state: used on cancel while the executor is still winding down — it
   *  keeps publishing into the same buffer and calls `complete` itself. */
  signalDone(runId: string): void {
    const e = this.emitters.get(runId);
    this.completed.add(runId);
    e?.emit('done');
    this.emitters.delete(runId);
  }

  /** The run is finished for good (called by its executor, or for an orphaned
   *  run): end streams, drop the cancel flag, start the eviction TTL. */
  complete(runId: string): void {
    this.signalDone(runId);
    this.active.delete(runId);
    this.cancelled.delete(runId);
    // Keep the buffer briefly available for late subscribers.
    this.scheduleEviction(runId);
  }

  /** Drop every in-memory trace of a completed run after the TTL. Re-completing
   *  (e.g. cancel after done) restarts the timer. `unref` so a pending eviction
   *  never keeps the process alive. */
  private scheduleEviction(runId: string): void {
    const prev = this.cleanupTimers.get(runId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.cleanupTimers.delete(runId);
      this.buffers.delete(runId);
      this.seq.delete(runId);
      this.completed.delete(runId);
      this.cancelled.delete(runId);
      // A late subscriber may have re-created an emitter after completion.
      this.emitters.delete(runId);
    }, this.completedTtlMs);
    timer.unref?.();
    this.cleanupTimers.set(runId, timer);
  }

  /** Whether a run has already completed (for replay-then-end late subscribers). */
  isComplete(runId: string): boolean {
    return this.completed.has(runId);
  }

  onDone(runId: string, listener: () => void): () => void {
    // A run that already completed fires immediately so late SSE subscribers,
    // after replaying the buffer, end the stream instead of hanging forever.
    if (this.completed.has(runId)) {
      queueMicrotask(listener);
      return () => undefined;
    }
    const e = this.emitterFor(runId);
    e.once('done', listener);
    return () => e.off('done', listener);
  }
}

export const runBus = new RunBus();
