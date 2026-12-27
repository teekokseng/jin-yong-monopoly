export type AnimSpeed = 1 | 2 | 0;

export interface AnimJob {
  kind: string;
  duration: number;
  run: (t: number) => void;
  done?: () => void;
}

// Queue canvas beats and honor 1× / 2× / Skip
export class AnimQueue {
  speed: AnimSpeed = 1;
  private jobs: AnimJob[] = [];
  private current: AnimJob | null = null;
  private elapsed = 0;

  // Set playback speed; 0 means skip remaining jobs
  setSpeed(speed: AnimSpeed): void {
    this.speed = speed;
    if (speed === 0) this.skipAll();
  }

  // Add a timed job to the tail of the queue
  push(job: AnimJob): void {
    if (this.speed === 0) {
      job.run(1);
      job.done?.();
      return;
    }
    this.jobs.push(job);
  }

  // Finish every queued job immediately
  skipAll(): void {
    if (this.current) {
      this.current.run(1);
      this.current.done?.();
      this.current = null;
    }
    for (const job of this.jobs) {
      job.run(1);
      job.done?.();
    }
    this.jobs = [];
    this.elapsed = 0;
  }

  // True when nothing is playing or waiting
  idle(): boolean {
    return !this.current && this.jobs.length === 0;
  }

  // Advance the queue by dt milliseconds
  tick(dt: number): void {
    if (this.speed === 0) return;
    let left = dt * this.speed;
    while (left > 0) {
      if (!this.current) {
        this.current = this.jobs.shift() ?? null;
        this.elapsed = 0;
        if (!this.current) return;
      }
      const dur = Math.max(1, this.current.duration);
      const remain = dur - this.elapsed;
      if (left < remain) {
        this.elapsed += left;
        this.current.run(this.elapsed / dur);
        return;
      }
      left -= remain;
      this.current.run(1);
      this.current.done?.();
      this.current = null;
      this.elapsed = 0;
    }
  }
}
