// Minimal in-process job queue with bounded concurrency (no Redis needed).
export class Queue {
  constructor(concurrency = 2) { this.c = concurrency; this.running = 0; this.q = []; }
  add(fn) { this.q.push(fn); this.#next(); }
  #next() {
    while (this.running < this.c && this.q.length) {
      const fn = this.q.shift(); this.running++;
      Promise.resolve().then(fn).catch(() => {}).finally(() => { this.running--; this.#next(); });
    }
  }
}
