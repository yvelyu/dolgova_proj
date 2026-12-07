import { forwardKinematics } from './forward.js';
import { positionJacobian } from './jacobian.js';
import { isFiniteVector } from './vector.js';
import { positionError } from './error.js';
import { clamp, constrainAngles, nearestAngle, RAD, shortestAngle } from '../robot/model.js';

export const defaultSolver = Object.freeze({ tolerance: 0.1, damping: 2.5, alpha: 0.9, maxDelta: 9 * RAD, maxIterations: 260 });
export function solverConfig(options = {}) {
  const params = { ...defaultSolver, ...options };
  if (![params.tolerance, params.damping, params.alpha, params.maxDelta].every((v) => Number.isFinite(v) && v > 0)
      || params.alpha > 1 || !Number.isSafeInteger(params.maxIterations) || params.maxIterations <= 0) {
    throw new Error('Проверьте параметры решателя.');
  }
  return params;
}

const difference = (a, b) => a.map((value, i) => value - b[i]);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const norm = (v) => Math.hypot(...v);
const transposeProduct = (j, v) => j[0].map((_, col) => j[0][col] * v[0] + j[1][col] * v[1] + j[2][col] * v[2]);
const transpose = (matrix) => matrix[0].map((_, i) => matrix.map((row) => row[i]));

// Solve the positive-definite 3×3 system with a Cholesky factorization.
function dls(j, error, damping, detail = false) {
  const scale = Math.max(damping, ...j.flat().map(Math.abs));
  if (!Number.isFinite(scale)) return null;
  const zero = j.every((row) => row.every((value) => value === 0));
  if (zero && !detail) return [0, 0, 0, 0];
  const normalized = j.map((row) => row.map((value) => value / scale));
  // Keep the diagonal regularization above the rounding noise of J·Jᵀ.
  const regularization = Math.max(damping / scale, 1e-7) ** 2;
  const a = normalized.map((row, i) => normalized.map((col, k) => dot(row, col) + (i === k ? regularization : 0)));
  const system = detail ? {
    effectiveJacobian: j, effectiveTranspose: transpose(j), scale, scaledMatrix: a,
    matrix: a.map((row) => row.map((value) => value * scale * scale)),
    effectiveDamping: Math.max(damping, scale * 1e-7),
    rhs: error.map((value) => value / scale),
  } : null;
  if (zero) return { ...system, primary: [0, 0, 0, 0], zero: true };
  const l00 = Math.sqrt(a[0][0]);
  const l10 = a[1][0] / l00, l20 = a[2][0] / l00;
  const l11 = Math.sqrt(a[1][1] - l10 ** 2);
  const l21 = (a[2][1] - l20 * l10) / l11;
  const l22 = Math.sqrt(a[2][2] - l20 ** 2 - l21 ** 2);
  const y0 = (error[0] / scale) / l00;
  const y1 = (error[1] / scale - l10 * y0) / l11;
  const y2 = (error[2] / scale - l20 * y0 - l21 * y1) / l22;
  const x2 = y2 / l22;
  const x1 = (y1 - l21 * x2) / l11;
  const x0 = (y0 - l10 * x1 - l20 * x2) / l00;
  const delta = transposeProduct(normalized, [x0, x1, x2]);
  if (!isFiniteVector(delta, 4)) return null;
  return detail ? { ...system, primary: delta, scaledSolution: [x0, x1, x2] } : delta;
}

function capDelta(delta, maxDelta) {
  const ratio = Math.min(1, maxDelta / Math.max(...delta.map(Math.abs)));
  return delta.map((value) => value * ratio);
}

export function workspaceBound(point, { baseHeight, lengths }) {
  const [x, y, z] = point;
  const dz = z - baseHeight;
  const distance = Math.hypot(x, y, dz);
  const outer = lengths.reduce((a, b) => a + b, 0);
  const longest = Math.max(...lengths);
  const inner = Math.max(0, longest - (outer - longest));
  const gap = Math.max(distance - outer, inner - distance, 0);
  const scale = Math.max(outer, baseHeight, ...point.map(Math.abs));
  const normalizedDistance = Math.hypot(x / scale, y / scale, Number.isFinite(dz) ? dz / scale : z / scale - baseHeight / scale);
  const normalizedGap = Math.max(normalizedDistance - outer / scale, inner / scale - normalizedDistance, 0);
  const epsilon = 8 * Number.EPSILON * Math.max(normalizedDistance, outer / scale);
  return { distance, outer, inner, gap, scale, normalizedGap, epsilon };
}

function nullspaceStep(j, preference, damping) {
  // (I − J# J) g with the same damped inverse. Backtracking checks the task error.
  const taskPart = dls(j, j.map((row) => dot(row, preference)), damping);
  return taskPart && difference(preference, taskPart);
}

export class IKSession {
  constructor(config, angles, point, options = {}) {
    const started = performance.now();
    const params = solverConfig(options);
    if (!isFiniteVector(point, 3)) throw new Error('Укажите три конечные координаты цели.');
    this.config = config;
    this.params = params;
    this.target = [...point];
    this.reference = constrainAngles(angles, config);
    this.angles = [...this.reference];
    this.pose = forwardKinematics(this.angles, config);
    this.error = positionError(point, this.pose.position).norm ?? Infinity;
    this.best = { angles: this.angles, error: this.error };
    this.iteration = 0;
    this.stalled = 0;
    this.phase = 'dls';
    this.tried = [];
    this.restart = null;
    this.bound = workspaceBound(point, config);
    this.resolution = 8 * Number.EPSILON * Math.max(config.baseHeight, this.bound.outer);
    this.diagnostics = this.inspect();
    // The spherical bound ignores joint stops. It proves exclusion only.
    if (this.bound.normalizedGap > params.tolerance / this.bound.scale + this.bound.epsilon) this.status = 'unreachable';
    else if (!Number.isFinite(this.error)) this.status = 'numeric';
    else if (this.error === 0) this.status = 'converged';
    else if (params.tolerance < this.resolution) this.status = 'numeric';
    else this.status = this.error <= params.tolerance ? 'converged' : 'running';
    this.stepMs = this.calculationMs = performance.now() - started;
  }

  snapshot() {
    return {
      status: this.status, iteration: this.iteration, phase: this.phase,
      error: Number.isFinite(this.error) ? this.error : null,
      target: this.target, angles: this.angles, pose: this.pose,
      best: this.best, bound: this.bound, diagnostics: this.diagnostics,
      config: this.config, parameters: this.params, calculationMs: this.calculationMs, stepMs: this.stepMs,
      residual: positionError(this.target, this.pose.position),
    };
  }

  inspect() {
    return {
      errorVector: positionError(this.target, this.pose.position).vector,
      jacobian: positionJacobian(this.pose), angles: this.angles, before: this.pose,
      alpha: this.params.alpha, damping: null, factor: null, increment: null,
    };
  }

  searchDirection(j, error, damping, allowPreference) {
    const active = this.config.limits.map(([min, max], i) => min === max && !(i === 0 && this.config.periodicBase));
    let delta, system, secondary;
    for (let pass = 0; pass <= 4; pass++) {
      const free = j.map((row) => row.map((value, i) => active[i] ? 0 : value));
      system = dls(free, error, damping, true);
      if (!system) return null;
      delta = system.primary;
      secondary = null;
      if (allowPreference) {
        const bias = this.reference.map((q, i) => {
          if (active[i]) return 0;
          const gap = q - this.angles[i];
          return 0.18 * Math.min(1, this.error / 20) * (i === 0 && this.config.periodicBase ? shortestAngle(gap) : gap);
        });
        secondary = nullspaceStep(free, bias, damping);
        if (secondary) delta = delta.map((value, i) => value + secondary[i]);
        if (!isFiniteVector(delta, 4)) return null;
      }
      let changed = false;
      this.angles.forEach((value, i) => {
        if (active[i] || (i === 0 && this.config.periodicBase)) return;
        const [min, max] = this.config.limits[i];
        if ((value <= min + 1e-10 && delta[i] < 0) || (value >= max - 1e-10 && delta[i] > 0)) {
          active[i] = true;
          changed = true;
        }
      });
      if (!changed) break;
    }
    return { ...system, locked: active, secondary, delta, capped: capDelta(delta.map((v) => this.params.alpha * v), this.params.maxDelta) };
  }

  trial(angles) {
    if (!isFiniteVector(angles, 4)) return null;
    const feasible = constrainAngles(angles, this.config);
    const pose = forwardKinematics(feasible, this.config);
    const error = positionError(this.target, pose.position).norm;
    return error !== null ? { angles: feasible, pose, error } : null;
  }

  advanceDLS({ errorVector, jacobian }) {
    // Increase damping if a trial fails. The final pass prioritizes position alone.
    let best, last;
    let usable = false;
    const minProgress = Math.min(this.params.tolerance * 0.01, this.error * 0.02);
    for (const [multiplier, bias] of [[1, true], [3, true], [1, false]]) {
      const damping = this.params.damping * multiplier;
      const direction = this.searchDirection(jacobian, errorVector, damping, bias);
      if (!direction) continue;
      for (const factor of [1, 0.5, 0.25, 0.125, 0.0625]) {
        const proposed = this.angles.map((value, i) => value + factor * direction.capped[i]);
        const candidate = this.trial(proposed);
        if (!candidate) continue;
        usable = true;
        const info = { candidate, damping, factor, direction, proposed };
        last = info;
        if (candidate.error < this.error - minProgress || candidate.error <= this.params.tolerance) return { ...info, usable };
        if (candidate.error < (best?.candidate.error ?? this.error) - this.resolution) best = info;
      }
    }
    return best ? { ...best, usable } : { ...last, candidate: null, usable };
  }

  selectRestart() {
    if (this.tried.length >= 5) return null;
    const direction = Math.atan2(this.target[1], this.target[0]);
    const elevation = Math.atan2(this.target[2] - this.config.baseHeight, Math.hypot(this.target[0], this.target[1]));
    const scale = this.bound.outer;
    let best;
    let score = Infinity;
    for (const side of [0, 1]) {
      const yaw = nearestAngle(direction + side * Math.PI, this.angles[0], this.config);
      const aim = side ? Math.PI - elevation : elevation;
      const [shoulders, elbows, wrists] = this.config.limits.slice(1).map(([min, max], i) => {
        const samples = [0, 0.16, 0.32, 0.5, 0.68, 0.84, 1].map((t) => min + (max - min) * t);
        return [...new Set([...samples, this.reference[i + 1], clamp(i === 0 ? aim : 0, min, max)])];
      });
      for (const shoulder of shoulders) for (const elbow of elbows) for (const wrist of wrists) {
        const q = [yaw, shoulder, elbow, wrist];
        if ([this.angles, ...this.tried].some((old) => this.poseDistance(q, old) < 0.42)) continue;
        const candidate = this.trial(q);
        if (!candidate) continue;
        const cost = candidate.error / scale + 0.032 * this.poseDistance(q, this.reference);
        if (cost < score) {
          best = candidate.angles;
          score = cost;
        }
      }
    }
    if (best) this.tried.push(best);
    return best;
  }

  poseDistance(a, b) {
    const gap = difference(a, b);
    if (this.config.periodicBase) gap[0] = shortestAngle(gap[0]);
    return norm(gap);
  }

  step() {
    if (this.status !== 'running') return this.snapshot();
    const started = performance.now();
    this.iteration++;
    this.diagnostics = this.inspect();
    let candidate;
    if (this.restart) {
      this.phase = 'search';
      const gap = difference(this.restart, this.angles);
      const delta = capDelta(gap, this.params.maxDelta);
      this.diagnostics.restart = { goal: this.restart, gap, capped: delta };
      this.diagnostics.proposed = this.angles.map((value, i) => value + delta[i]);
      candidate = this.trial(this.diagnostics.proposed);
      if (Math.max(...gap.map(Math.abs)) <= this.params.maxDelta + 1e-10) this.restart = null;
      if (!candidate) this.status = 'numeric';
    } else {
      this.phase = 'dls';
      const result = this.advanceDLS(this.diagnostics);
      candidate = result.candidate;
      this.diagnostics.damping = result.damping ?? null;
      this.diagnostics.factor = result.factor ?? null;
      this.diagnostics.direction = result.direction ?? null;
      this.diagnostics.proposed = result.proposed ?? null;
      if (!result.usable) {
        this.status = 'numeric';
        return this.finishStep(started);
      }
      this.stalled = candidate && this.error - candidate.error > Math.min(0.001, this.params.tolerance * 0.01)
        ? 0 : this.stalled + 1;
      if (this.stalled >= 5) {
        this.restart = this.selectRestart();
        this.stalled = 0;
        if (!this.restart) this.status = 'stalled';
      }
    }
    if (candidate) {
      this.diagnostics.increment = difference(candidate.angles, this.angles);
      Object.assign(this, candidate);
      if (this.error < this.best.error) this.best = { angles: this.angles, error: this.error };
    }
    if (this.error <= this.params.tolerance) this.status = 'converged';
    if (this.status === 'running' && this.iteration >= this.params.maxIterations) this.status = 'limit';
    return this.finishStep(started);
  }

  finishStep(started) {
    this.stepMs = performance.now() - started;
    this.calculationMs += this.stepMs;
    return this.snapshot();
  }
}
