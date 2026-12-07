import { IKSession } from '../kinematics/inverse.js';
import { shortestAngle } from './model.js';

const autoPeriod = 65;

export class MotionPlanner {
  constructor() {
    this.cancel();
  }

  cancel() {
    this.session = null;
    this.plan = null;
    this.paused = false;
    this.nextStepAt = 0;
  }

  start(config, angles, point, options, now) {
    this.session = new IKSession(config, angles, point, options);
    this.paused = false;
    this.nextStepAt = now + 35;
    return this.present(this.session.snapshot(), angles, now, 0);
  }

  setPaused(paused, now) {
    this.paused = paused;
    this.nextStepAt = now;
  }

  setMotionEnd(endsAt) {
    if (this.plan && !this.plan.settled) this.plan.endsAt = endsAt;
  }

  step(now, mode) {
    if (this.paused || this.plan?.snapshot.status !== 'running' || this.plan.endsAt > now) return null;
    if (mode === 'auto' && now < this.nextStepAt) return null;
    const previous = this.plan.angles;
    this.nextStepAt = now + autoPeriod;
    return this.present(this.session.step(), previous, now, mode === 'auto' ? 54 : 118);
  }

  present(snapshot, previous, now, stepDuration) {
    const failed = ['limit', 'stalled', 'numeric'].includes(snapshot.status);
    const recovering = failed && Number.isFinite(snapshot.error) && snapshot.best.error < snapshot.error;
    const angles = recovering ? snapshot.best.angles : snapshot.angles;
    const displacement = angles.map((angle, i) => {
      const gap = angle - previous[i];
      return i === 0 && this.session.config.periodicBase ? shortestAngle(gap) : gap;
    });
    const duration = recovering ? Math.max(260, 440 * Math.max(...displacement.map(Math.abs)))
      : displacement.some((angle) => angle !== 0) ? stepDuration : 0;
    this.plan = { snapshot, angles, duration, endsAt: now + duration, recovering, settled: false };
    return this.plan;
  }

  settle(now) {
    if (this.paused || !this.plan || this.plan.settled || now < this.plan.endsAt) return null;
    this.plan.settled = true;
    return this.plan.snapshot.status;
  }
}
