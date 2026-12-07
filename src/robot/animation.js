import { RAD, shortestAngle } from './model.js';

// Quintic easing reaches maximum slope 15/8 and maximum curvature 10√3/3.
const QUINTIC_SPEED = 15 / 8;
const QUINTIC_ACCELERATION = 10 / Math.sqrt(3);
const STOPPED = Object.freeze([0, 0, 0, 0]);

export const DEFAULT_MOTION_LIMITS = Object.freeze({
  maxVelocity: 240 * RAD,
  maxAcceleration: 2400 * RAD,
});

function brakeAxis(angle, velocity, t, limit) {
  const speed = Math.abs(velocity);
  const direction = Math.sign(velocity);
  const time = Math.min(t, speed / limit);
  const remaining = Math.max(0, speed - limit * time);
  return [angle + direction * time * (speed + remaining) / 2, direction * remaining];
}

function makeBrake(state, now, limit) {
  const seconds = Math.max(...state.velocities.map(Math.abs)) / limit;
  return {
    ...state,
    start: now,
    end: now + seconds * 1000,
    stop: state.angles.map((angle, i) => brakeAxis(angle, state.velocities[i], seconds, limit)[0]),
  };
}

/**
 * Analytic joint trajectories in radians, sampled at monotonic wall-clock times in ms.
 * A command first brakes existing velocities, then starts a synchronized quintic move.
 */
export class PoseAnimator {
  constructor(angles, limits = DEFAULT_MOTION_LIMITS) {
    this.limits = { ...DEFAULT_MOTION_LIMITS, ...limits };
    if (!Object.values(this.limits).every((value) => Number.isFinite(value) && value > 0)) {
      throw new RangeError('Скорость и ускорение суставов должны быть положительными.');
    }
    this.speed = 1;
    this.reset(angles);
  }

  reset(angles) {
    this.to = [...angles];
    this.command = null;
    this.pending = null;
    this.trajectory = null;
    this.endsAt = 0;
  }

  moving(now) {
    return now < this.endsAt;
  }

  progress(now) {
    if (!this.trajectory) return 1;
    const start = this.trajectory.brake.start;
    const duration = this.endsAt - start;
    return duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
  }

  state(now) {
    if (!this.trajectory || !this.moving(now)) return { angles: this.to, velocities: STOPPED };
    const { brake, seconds } = this.trajectory;
    if (now < brake.end) {
      const t = Math.max(0, (now - brake.start) / 1000);
      const axes = brake.angles.map((angle, i) => brakeAxis(angle, brake.velocities[i], t, this.limits.maxAcceleration));
      return { angles: axes.map(([angle]) => angle), velocities: axes.map(([, velocity]) => velocity) };
    }
    const t = (now - brake.end) / (seconds * 1000);
    const fraction = Math.min(1, t * t * t * (10 + t * (-15 + t * 6)));
    const derivative = 30 * t * t * (1 - t) ** 2 / seconds;
    return {
      angles: brake.stop.map((angle, i) => angle + (this.to[i] - angle) * fraction),
      velocities: brake.stop.map((angle, i) => (this.to[i] - angle) * derivative),
    };
  }

  sample(now) {
    return this.state(now).angles;
  }

  move(angles, now, duration = 0, periodicBase = false) {
    const brake = makeBrake(this.state(now), now, this.limits.maxAcceleration);
    this.to = [...angles];
    if (periodicBase) this.to[0] = brake.stop[0] + shortestAngle(this.to[0] - brake.stop[0]);
    this.command = { angles: this.to, duration, periodicBase };
    this.pending = null;
    const span = Math.max(...this.to.map((angle, i) => Math.abs(angle - brake.stop[i])));
    // At 1× use headroom for 1.5× and 2× playback without exceeding either bound.
    const rate = Math.min(1, this.speed / 2);
    const v = this.limits.maxVelocity * rate;
    const a = this.limits.maxAcceleration * rate ** 2;
    const seconds = span === 0 ? 0 : Math.max(duration / (1000 * this.speed),
      QUINTIC_SPEED * (span / v), Math.sqrt(QUINTIC_ACCELERATION * (span / a)));
    this.trajectory = { brake, seconds };
    this.endsAt = brake.end + seconds * 1000;
    return this.endsAt;
  }

  hold(now) {
    const brake = makeBrake(this.state(now), now, this.limits.maxAcceleration);
    this.to = brake.stop;
    this.command = null;
    this.trajectory = { brake, seconds: 0 };
    this.endsAt = brake.end;
    return this.endsAt;
  }

  brake(now) {
    this.pending = null;
    return this.hold(now);
  }

  pause(now) {
    if (!this.command || !this.moving(now)) return this.endsAt;
    this.pending = this.command;
    return this.hold(now);
  }

  resume(now) {
    if (!this.pending) return this.endsAt;
    const { angles, duration, periodicBase } = this.pending;
    return this.move(angles, now, duration, periodicBase);
  }

  setSpeed(multiplier, now) {
    if (!Number.isFinite(multiplier) || multiplier <= 0 || this.speed === multiplier) return this.endsAt;
    this.speed = multiplier;
    if (!this.command || !this.moving(now)) return this.endsAt;
    const { angles, duration, periodicBase } = this.command;
    return this.move(angles, now, duration, periodicBase);
  }
}
