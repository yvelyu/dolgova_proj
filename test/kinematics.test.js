import assert from 'node:assert/strict';
import { test } from 'vitest';
import { Vector3 } from 'three';
import { forwardKinematics } from '../src/kinematics/forward.js';
import { positionJacobian } from '../src/kinematics/jacobian.js';
import { defaultSolver, IKSession, workspaceBound } from '../src/kinematics/inverse.js';
import { defaultRobot, displayedAngles, RAD, robotConfig } from '../src/robot/model.js';
import { PoseAnimator } from '../src/robot/animation.js';
import { makeRobotMeshes } from '../src/scene/robotMeshes.js';
import { TargetQueue } from '../src/robot/targets.js';
import { IterationHistory } from '../src/robot/history.js';

const config = robotConfig(defaultRobot);
const radians = (q) => q.map((value) => value * RAD);
const close = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);
const closeVector = (actual, expected, tolerance) =>
  actual.forEach((value, i) => close(value, expected[i], tolerance));

function finish(session) {
  while (session.status === 'running') {
    const previous = session.angles;
    const next = session.step();
    assert.ok(Number.isFinite(next.error));
    next.angles.forEach((q, i) => assert.ok(Math.abs(q - previous[i]) <= session.params.maxDelta + 1e-10));
  }
  return session.snapshot();
}

test('FK gives known translations and rotation for a straight arm', () => {
  const pose = forwardKinematics([0, 0, 0, 0], config);
  assert.deepEqual(pose.joints, [[0, 0, 100], [0, 0, 100], [250, 0, 100], [450, 0, 100]]);
  assert.deepEqual(pose.position, [550, 0, 100]);
  closeVector(pose.toolMatrix, [1, 0, 0, 550, 0, 1, 0, 0, 0, 0, 1, 100, 0, 0, 0, 1]);
  assert.equal(pose.local.length, 5);
  assert.equal(pose.frames.length, 5);
});

test('Z-up and positive pitch agree with the FK frame orientation', () => {
  const pose = forwardKinematics(radians([90, 90, 0, 0]), config);
  closeVector(pose.position, [0, 0, 650]);
  closeVector(pose.orientation.rotation.map((row) => row[0]), [0, 0, 1]);
  closeVector([pose.orientation.yaw, pose.orientation.pitch, pose.orientation.roll], radians([90, 90, 0]));
  const flat = forwardKinematics(radians([90, 0, 0, 0]), config);
  closeVector(flat.position, [0, 550, 100]);
});

test('the visual TCP and each joint frame use the same matrices as FK', () => {
  const changed = robotConfig({ ...defaultRobot, baseHeight: 140, lengths: [293, 166, 115] });
  const visual = makeRobotMeshes(changed);
  for (const q of [changed.initial, radians([68, 0, 35, -92])]) {
    const pose = forwardKinematics(q, changed);
    visual.setPose(pose);
    visual.root.updateMatrixWorld(true);
    const [base, ...jointsAndTool] = visual.root.children;
    assert.ok(base.children.length > 0);
    jointsAndTool.forEach((frame, i) => {
      closeVector(frame.getWorldPosition(new Vector3()).toArray(), [...pose.joints, pose.position][i]);
      closeVector(new Vector3(1, 0, 0).transformDirection(frame.matrixWorld).toArray(),
        [pose.frames[i][0], pose.frames[i][4], pose.frames[i][8]]);
    });
  }
  visual.dispose();
});

test('analytical Jacobian agrees with a central finite difference', () => {
  const h = 1e-6;
  for (const q of [config.initial, [0, 0, 0, 0], radians([111, -40, 78, 16])]) {
    const j = positionJacobian(forwardKinematics(q, config));
    for (let col = 0; col < 4; col++) {
      const lower = forwardKinematics(q.map((v, i) => i === col ? v - h : v), config).position;
      const upper = forwardKinematics(q.map((v, i) => i === col ? v + h : v), config).position;
      j.forEach((row, i) => close(row[col], (upper[i] - lower[i]) / (2 * h), 1e-6));
    }
  }
});

test('translation of the base leaves the positional Jacobian unchanged', () => {
  const raised = robotConfig({ ...defaultRobot, baseHeight: 1e17 });
  const regular = positionJacobian(forwardKinematics(config.initial, config));
  const translated = positionJacobian(forwardKinematics(raised.initial, raised));
  assert.deepEqual(translated, regular);
});

test('DLS converges to the demonstration target within 0.1 mm', () => {
  const goal = [430, 190, 285];
  const result = finish(new IKSession(config, config.initial, goal));
  assert.equal(result.status, 'converged');
  assert.ok(result.error <= 0.1);
  assert.ok(Math.hypot(...goal.map((value, i) => value - result.pose.position[i])) <= 0.1);
});

test('a locally reachable target preserves a nearby redundant pose', () => {
  const q = radians([50, 23, -110, 63]);
  const goal = forwardKinematics(radians([51, 24, -110, 63]), config).position;
  const result = finish(new IKSession(config, q, goal));
  assert.equal(result.status, 'converged');
  assert.ok(result.angles.every((angle, i) => Math.abs(angle - q[i]) < 3 * RAD));
  assert.equal(new IKSession(config, q, forwardKinematics(q, config).position).status, 'converged');
});

test('the solver escapes a straight, singular start for an inward radial target', () => {
  const result = finish(new IKSession(config, [0, 0, 0, 0], [450, 0, 100]));
  assert.equal(result.status, 'converged');
  assert.ok(result.error <= defaultSolver.tolerance);
});

test('the bounded restart search handles difficult targets near joint limits', () => {
  const known = [[-60, 117, -123, -79], [-46, 44, 141, 39], [-144, 95, 139, 146],
    [80, 55, 123, 82], [102, -1, 149, 17], [11, 78, 144, 86]];
  for (const q of known) {
    const goal = forwardKinematics(radians(q), config).position;
    const result = finish(new IKSession(config, config.initial, goal));
    assert.equal(result.status, 'converged', q.join(', '));
    assert.ok(result.error <= 0.1);
  }
});

test('a full turn uses the short arc across the display seam', () => {
  const start = radians([179, 28, -43, 26]);
  const target = forwardKinematics(radians([-179, 28, -43, 26]), config).position;
  const result = finish(new IKSession(config, start, target));
  assert.equal(result.status, 'converged');
  close(result.angles[0] / RAD, 181, 0.03);
  close(displayedAngles(result.angles, config)[0], -179, 0.03);
  const animator = new PoseAnimator(start);
  const end = animator.move(radians([-179, 28, -43, 26]), 100, 100, true);
  close(animator.sample((100 + end) / 2)[0] / RAD, 180);
});

test('a limited base takes the permissible in-range path and keeps locked joints fixed', () => {
  const limited = robotConfig({ ...defaultRobot, initial: [169, 30, -40, 20],
    limits: [[-170, 170], [30, 30], [-40, -40], [20, 20]] });
  const goal = forwardKinematics(radians([-169, 30, -40, 20]), limited).position;
  const session = new IKSession(limited, limited.initial, goal);
  while (session.status === 'running') {
    const previous = session.angles[0];
    const { angles } = session.step();
    assert.ok(angles[0] >= limited.limits[0][0] && angles[0] <= limited.limits[0][1]);
    assert.ok(Math.abs(angles[0] - previous) <= defaultSolver.maxDelta + 1e-10);
    closeVector(angles.slice(1), limited.initial.slice(1));
  }
  assert.equal(session.status, 'converged');
  close(session.angles[0] / RAD, -169, 0.03);
});

test('inner/outer geometric exclusion and numerical failure have distinct outcomes', () => {
  assert.equal(new IKSession(config, config.initial, [560, 0, 100]).status, 'unreachable');
  assert.equal(new IKSession(config, config.initial, [550.05, 0, 100]).status, 'running');
  const inner = robotConfig({ ...defaultRobot, lengths: [300, 75, 35] });
  assert.equal(workspaceBound([0, 0, 100], inner).inner, 190);
  assert.equal(new IKSession(inner, inner.initial, [50, 0, 100]).status, 'unreachable');
  const locked = robotConfig({ ...defaultRobot, limits: defaultRobot.initial.map((angle) => [angle, angle]) });
  assert.equal(finish(new IKSession(locked, locked.initial, [300, 0, 100])).status, 'stalled');
  assert.equal(finish(new IKSession(config, config.initial, [300, 0, 100], { maxIterations: 1 })).status, 'limit');
});

test('overflowing distances and precision limits produce distinct safe results', () => {
  const far = new IKSession(config, config.initial, [1.7e308, 1.7e308, 0]);
  assert.equal(far.status, 'unreachable');
  assert.equal(far.snapshot().error, null);
  assert.equal(far.step().iteration, 0);
  const long = robotConfig({ ...defaultRobot, baseHeight: 0, lengths: [1e308, 1e307, 1e307] });
  const inside = workspaceBound([9e307, 0, 0], long);
  assert.equal(inside.gap, 0);
  assert.ok(Number.isFinite(inside.inner));
  const demanding = new IKSession(config, config.initial, [430, 190, 285], { tolerance: 1e-18 });
  assert.equal(demanding.status, 'numeric');
  assert.ok(Number.isFinite(demanding.snapshot().error));
  assert.ok(demanding.pose.position.every(Number.isFinite));
  assert.throws(() => robotConfig({ ...defaultRobot, baseHeight: 1e308, lengths: [1e308, 1e307, 1e307] }));
  assert.throws(() => new IKSession(config, [0, NaN, 0, 0], [1, 2, 3]));
  assert.throws(() => new IKSession(config, config.initial, [1, , 3]));
});

test('the first diagnostic records the actual state before and after the accepted step', () => {
  const goal = [430, 190, 285];
  const session = new IKSession(config, config.initial, goal, { damping: Number.MIN_VALUE });
  const before = session.snapshot();
  const after = session.step();
  const { jacobian, errorVector, increment, angles } = after.diagnostics;
  assert.deepEqual(jacobian, positionJacobian(before.pose));
  closeVector(errorVector, goal.map((value, i) => value - before.pose.position[i]));
  closeVector(angles, before.angles);
  closeVector(increment, after.angles.map((value, i) => value - before.angles[i]));
  assert.ok(after.error < before.error);
  assert.equal(finish(session).status, 'converged');
});

test('dimension and limit changes enter the numerical model, and invalid settings are rejected', () => {
  const altered = robotConfig({ ...defaultRobot, baseHeight: 135, lengths: [285, 178, 112] });
  const target = forwardKinematics(radians([42, 17, -48, 23]), altered).position;
  assert.equal(finish(new IKSession(altered, altered.initial, target)).status, 'converged');
  assert.throws(() => robotConfig({ ...defaultRobot, lengths: [0, 100, 100] }));
  assert.throws(() => robotConfig({ ...defaultRobot, initial: [0, 999, 0, 0] }));
  assert.throws(() => new IKSession(config, config.initial, target, { damping: 0 }));
});

test('route order and bounded CSV history preserve separate target runs', () => {
  const queue = new TargetQueue([430, 190, 285]);
  const log = new IterationHistory(2);
  queue.add();
  queue.add([330, 90, 150]);
  for (const [run, target] of [queue.start(), queue.advance()].entries()) {
    const session = new IKSession(config, config.initial, target);
    log.record(run + 1, session.snapshot());
    log.record(run + 1, finish(session));
  }
  assert.equal(queue.advance(), undefined);
  assert.equal(queue.active, null);
  assert.equal(log.rows.length, 2);
  assert.deepEqual(log.rows.map((row) => row.target), [[330, 90, 150], [330, 90, 150]]);
  assert.match(log.toCSV(), /error_mm.*j4_deg\r\n2,0,/);
});
