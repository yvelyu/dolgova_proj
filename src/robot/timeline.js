export class PoseTimeline {
  constructor(now, angles) {
    this.reset(now, angles);
  }

  reset(now, angles) {
    this.start = now;
    this.samples = [{ time: 0, angles: [...angles] }];
    this.position = 0;
  }

  get duration() { return this.samples.at(-1).time; }

  record(now, angles) {
    const last = this.samples.at(-1);
    const time = Math.max(0, now - this.start);
    if (time <= last.time || angles.every((value, i) => value === last.angles[i])) return;
    if (this.samples.length > 4200) {
      this.samples = this.samples.filter((_, i, samples) => i % 2 === 0 || i === samples.length - 1);
    }
    this.samples.push({ time, angles: [...angles] });
    this.position = time;
  }

  seek(time) {
    this.position = Math.max(0, Math.min(this.duration, time));
    let start = 0, end = this.samples.length - 1;
    while (end - start > 1) {
      const middle = Math.floor((start + end) / 2);
      if (this.samples[middle].time <= this.position) start = middle;
      else end = middle;
    }
    const left = this.samples[start], right = this.samples[end];
    if (left === right) return left.angles;
    const t = (this.position - left.time) / (right.time - left.time);
    return left.angles.map((value, i) => value + t * (right.angles[i] - value));
  }
}
