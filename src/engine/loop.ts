export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

/** Fixed-timestep accumulator. Feed it real elapsed seconds; it calls `step` 0..maxSteps times. */
export class FixedLoop {
  private acc = 0;
  constructor(public maxSteps = 5) {}
  /** Returns interpolation alpha in [0,1) for rendering. */
  advance(elapsed: number, step: () => void): number {
    this.acc += Math.min(elapsed, 0.25);
    let n = 0;
    while (this.acc >= DT && n < this.maxSteps) {
      step();
      this.acc -= DT;
      n++;
    }
    if (this.acc >= DT) this.acc = 0; // drop backlog (spiral-of-death guard)
    return this.acc / DT;
  }
}
