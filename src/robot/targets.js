import { isFiniteVector } from '../kinematics/vector.js';

export class TargetQueue {
  constructor(point) {
    this.set(point);
    this.points = [];
    this.nextId = 1;
    this.stop();
  }

  set(point) {
    if (!isFiniteVector(point, 3)) throw new Error('Укажите три конечные координаты цели.');
    this.point = [...point];
  }

  add(point = this.point) {
    if (!isFiniteVector(point, 3)) throw new Error('Укажите три конечные координаты цели.');
    this.points.push({ id: this.nextId++, point: [...point] });
  }

  replace(points) {
    if (!Array.isArray(points) || [...points].some((point) => !isFiniteVector(point, 3))) {
      throw new Error('В маршруте должны быть только конечные координаты.');
    }
    this.stop();
    this.points = points.map((point, index) => ({ id: index + 1, point: [...point] }));
    this.nextId = this.points.length + 1;
  }

  remove(id) {
    this.points = this.points.filter((waypoint) => waypoint.id !== id);
    if (this.active === id) this.stop();
  }

  start() {
    this.readyAt = null;
    this.active = this.points[0]?.id ?? null;
    return this.current();
  }

  current() {
    return this.points.find((point) => point.id === this.active)?.point;
  }

  advance() {
    const index = this.points.findIndex((point) => point.id === this.active);
    this.active = index < 0 ? null : this.points[index + 1]?.id ?? null;
    return this.current();
  }

  scheduleNext(now) {
    if (this.active !== null) this.readyAt = now + 180;
  }

  takeNext(now) {
    if (this.readyAt === null || now < this.readyAt) return null;
    this.readyAt = null;
    const point = this.advance();
    return point ? { point } : { done: true };
  }

  stop() {
    this.active = null;
    this.readyAt = null;
  }
}
