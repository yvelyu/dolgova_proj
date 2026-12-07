import { forwardKinematics } from '../kinematics/forward.js';
import { isFiniteVector } from '../kinematics/vector.js';

export const RAD = Math.PI / 180;
export const TURN = 2 * Math.PI;
export const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
export const shortestAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const jointNames = ['Основание', 'Плечо', 'Локоть', 'Запястье'];

export const defaultRobot = {
  baseHeight: 100,
  lengths: [250, 200, 100],
  initial: [17, 55, -84, 43],
  limits: [[-180, 180], [-110, 125], [-150, 150], [-165, 165]],
};

export function robotConfig({ baseHeight, lengths, initial, limits } = {}) {
  if (!Number.isFinite(baseHeight) || baseHeight < 0 || !isFiniteVector(lengths, 3)
      || lengths.some((value) => value <= 0)) {
    throw new Error('Высота основания должна быть неотрицательной, а длины звеньев — положительными.');
  }
  if (!Number.isFinite(lengths.reduce((a, b) => a + b, baseHeight))) {
    throw new Error('Суммарные размеры робота выходят за числовой диапазон.');
  }
  const validAngles = isFiniteVector(initial, 4) && Array.isArray(limits) && limits.length === 4
    && initial.every((angle, i) => isFiniteVector(limits[i], 2)
      && angle >= limits[i][0] && angle <= limits[i][1]);
  if (!validAngles) throw new Error('Для каждого сустава должно выполняться: минимум ≤ начальный угол ≤ максимум.');
  return {
    baseHeight, lengths: [...lengths],
    initial: initial.map((value) => value * RAD),
    limits: limits.map((pair) => pair.map((value) => value * RAD)),
    // Exactly one turn is a coordinate seam. Other ranges have physical stops.
    periodicBase: Math.abs((limits[0][1] - limits[0][0]) - 360) < 1e-8,
  };
}

export function constrainAngles(q, config) {
  if (!isFiniteVector(q, 4)) throw new Error('Укажите четыре конечных угла суставов.');
  return q.map((value, i) => config.periodicBase && i === 0 ? value : clamp(value, ...config.limits[i]));
}

export function displayedAngles(q, config) {
  const degrees = q.map((value) => value / RAD);
  if (config.periodicBase) {
    const min = config.limits[0][0] / RAD;
    degrees[0] = ((degrees[0] - min) % 360 + 360) % 360 + min;
  }
  return degrees;
}

export function nearestAngle(angle, reference, config) {
  if (config.periodicBase) return reference + shortestAngle(angle - reference);
  const [min, max] = config.limits[0];
  const nearest = Math.round((reference - angle) / TURN);
  const first = Math.ceil((min - angle) / TURN);
  const last = Math.floor((max - angle) / TURN);
  if (first <= last) return clamp(angle + TURN * clamp(nearest, first, last), min, max);
  return Math.abs(shortestAngle(angle - min)) <= Math.abs(shortestAngle(angle - max)) ? min : max;
}

export class RobotModel {
  constructor(config) {
    this.configure(config);
  }

  configure(config) {
    this.config = config;
    this.setPose(config.initial);
  }

  setPose(angles) {
    this.angles = constrainAngles(angles, this.config);
    this.pose = forwardKinematics(this.angles, this.config);
    return this.pose;
  }
}
