import assert from 'node:assert/strict';
import { test } from 'vitest';
import { PerspectiveCamera, Plane, Ray, Raycaster, Vector3 } from 'three';
import { Viewport } from '../src/scene/viewport.js';

function harness() {
  const handlers = new Map();
  const picked = [];
  let drags = 0;
  const view = {
    canvas: {
      addEventListener(type, handler) { handlers.set(type, handler); },
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture() {},
    },
    height: 100,
    camera: { position: new Vector3(0, 0, 150), fov: 90 },
    marker: { position: new Vector3(0, 0, 100), visible: true },
    projection: () => ({ x: 50, y: 50, visible: true }),
    hitHandle: () => -1,
    hitRadius: 19,
    target: [0, 0, 100],
    planePoint: ({ clientX, clientY }, z) => [clientX, clientY, z],
    pick(point) { picked.push(point); },
    preview(point) { this.target = point; },
    beginDrag() { drags++; },
    cancelDrag(point) { this.target = point; },
  };
  Viewport.prototype.installGestures.call(view);
  const fire = (type, x, y, button = 0, options = {}) => handlers.get(type)({
    clientX: x, clientY: y, button, pointerId: 1, pointerType: 'mouse',
    preventDefault() {}, stopImmediatePropagation() {}, ...options,
  });
  return { view, fire, picked, drags: () => drags };
}

test('a viewport click selects XY at target height, while dragging the background orbits', () => {
  const { fire, picked } = harness();
  fire('pointerdown', 5, 6);
  fire('pointerup', 5, 6);
  fire('pointerdown', 5, 6);
  fire('pointermove', 30, 20);
  fire('pointerup', 30, 20);
  assert.deepEqual(picked, [[5, 6, 100]]);
});

test('dragging the marker moves XY at fixed Z, and a canceled drag restores it', () => {
  const { view, fire, picked, drags } = harness();
  fire('pointerdown', 50, 50);
  fire('pointermove', 60, 60);
  fire('pointermove', 70, 65);
  fire('pointerup', 70, 65);
  assert.equal(drags(), 1);
  assert.deepEqual(picked, [[20, 15, 100]]);
  fire('pointerdown', 50, 50);
  fire('pointermove', 60, 75);
  fire('pointercancel', 60, 75);
  assert.deepEqual(view.target, [20, 15, 100]);
  assert.equal(picked.length, 1);
});

test('a constrained marker handle moves only its own axis', () => {
  const { fire, picked, view } = harness();
  view.hitHandle = () => 1;
  view.axisParameter = (event) => event.clientY * 2;
  fire('pointerdown', 80, 52);
  fire('pointermove', 100, 68);
  fire('pointerup', 100, 68);
  assert.deepEqual(picked, [[0, 32, 100]]);
});

test('camera panning never selects a position', () => {
  const { fire, picked, view } = harness();
  fire('pointerdown', 50, 50, 0, { shiftKey: true });
  fire('pointerup', 50, 50, 0, { shiftKey: true });
  view.panning = true;
  fire('pointerdown', 5, 6);
  fire('pointerup', 5, 6);
  assert.deepEqual(picked, []);
});

test('the placement ray intersects an explicit Z plane and skips grazing rays', () => {
  const view = { positioningPlane: new Plane(new Vector3(0, 0, 1)) };
  view.pointerRay = () => new Ray(new Vector3(1, 2, 8), new Vector3(0, 0, -1));
  assert.deepEqual(Viewport.prototype.planePoint.call(view, {}, 5), [1, 2, 5]);
  view.pointerRay = () => new Ray(new Vector3(1, 2, 8), new Vector3(1, 0, 0));
  assert.equal(Viewport.prototype.planePoint.call(view, {}, 5), undefined);
});

test('axis projection recovers the world distance from a perspective pointer ray', () => {
  const camera = new PerspectiveCamera(35, 2, 1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(260, -310, 225);
  camera.lookAt(12, 31, 59);
  camera.updateMatrixWorld();
  const ray = new Raycaster();
  const view = {
    pointerRay(point) { ray.setFromCamera(point, camera); return ray.ray; },
  };
  const anchor = new Vector3(12, 31, 59);
  for (const [index, distance] of [-32, 44, -18].entries()) {
    const world = anchor.clone();
    world.setComponent(index, world.getComponent(index) + distance);
    const parameter = Viewport.prototype.axisParameter.call(view, world.project(camera), anchor, index);
    assert.ok(Math.abs(parameter - distance) < 1e-8);
  }
});

test('a right drag changes only Z, and a stationary right click leaves the goal alone', () => {
  const { fire, picked, drags } = harness();
  fire('pointerdown', 32, 42, 2);
  fire('pointerup', 32, 42, 2);
  assert.equal(drags(), 0);
  assert.equal(picked.length, 0);
  fire('pointerdown', 32, 42, 2);
  fire('pointermove', 33, 22, 2);
  fire('pointerup', 33, 22, 2);
  assert.equal(drags(), 1);
  assert.deepEqual(picked, [[0, 0, 120]]);
});
