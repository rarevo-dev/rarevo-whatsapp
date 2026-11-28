// Inline queue: Queue.add runs the Worker processor right away, retries up to
// opts.attempts, and fires the worker's 'failed' listeners like BullMQ does.
const W = global.__bullWorkers = global.__bullWorkers || {};
class Queue { constructor(n) { this.name = n; } on() { return this; }
  async add(name, data, opts = {}) {
    const job = { id: opts.jobId, name, data, attemptsMade: 0, opts };
    const w = W[this.name]; if (!w) return job;
    const max = opts.attempts || 1;
    while (job.attemptsMade < max) {
      try { job.returnvalue = await w.fn(job); return job; }
      catch (e) { job.attemptsMade++; job.failedReason = e.message;
        (global.__jobErrors = global.__jobErrors || []).push(e.message);
        for (const l of w.ls.failed || []) await l(job, e);
        if (e.skipRetry) return job; }
    }
    return job;
  }
  async close() {} async getJobCounts() { return {}; } }
class Worker { constructor(n, fn) { this.ls = {}; this.fn = fn; W[n] = this; } on(ev, l) { (this.ls[ev] = this.ls[ev] || []).push(l); return this; } async close() {} }
class QueueEvents { constructor() {} on() { return this; } async close() {} }
module.exports = { Queue, Worker, QueueEvents };
