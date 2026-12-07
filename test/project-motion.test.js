import assert from 'node:assert/strict';
import { test } from 'vitest';
import { defaultSolver } from '../src/kinematics/inverse.js';
import { PoseAnimator } from '../src/robot/animation.js';
import { defaultRobot, RAD, RobotModel, robotConfig } from '../src/robot/model.js';
import { MotionPlanner } from '../src/robot/planner.js';
import { TargetQueue } from '../src/robot/targets.js';
import { readProject, writeProject } from '../src/project/storage.js';

const config = robotConfig(defaultRobot);
const target = [430, 190, 285];

test('automatic and manual motion consume the same steps and settle after the rendered movement', () => {
  const traces = [];
  for (const mode of ['auto', 'step']) {
    const planner = new MotionPlanner();
    const animator = new PoseAnimator(config.initial);
    planner.start(config, config.initial, target, defaultSolver, 0);
    if (mode === 'auto') {
      planner.setPaused(true, 0);
      assert.equal(planner.step(200, mode), null);
      planner.setPaused(false, 0);
    }
    const trace = [];
    let now = 400;
    for (let i = 0; i < 20; i++) {
      const command = planner.step(now, mode);
      if (!command) break;
      trace.push(command.snapshot.angles);
      planner.setMotionEnd(animator.move(command.angles, now, command.duration, config.periodicBase));
      assert.equal(planner.plan.endsAt, animator.endsAt);
      assert.equal(planner.step(now + 2, mode), null);
      assert.equal(planner.settle(now + 2), null);
      assert.equal(planner.settle(command.endsAt), command.snapshot.status);
      assert.equal(planner.settle(command.endsAt + 1), null);
      assert.ok(animator.sample(command.endsAt).every((angle, i) => Math.abs(angle - command.angles[i]) < 1e-10));
      now = command.endsAt + 65;
    }
    assert.equal(planner.plan.snapshot.status, 'converged');
    traces.push(trace);
  }
  assert.deepEqual(traces[0], traces[1]);
});

test('planner waits at a paused waypoint until the physical movement resumes and finishes', () => {
  const planner = new MotionPlanner();
  const animator = new PoseAnimator(config.initial);
  planner.start(config, config.initial, target, defaultSolver, 0);
  const command = planner.step(100, 'auto');
  const arrival = animator.move(command.angles, 100, command.duration, config.periodicBase);
  planner.setMotionEnd(arrival);
  const halfway = (100 + arrival) / 2;
  planner.setPaused(true, halfway);
  const stoppedAt = animator.pause(halfway);
  planner.setMotionEnd(stoppedAt);
  assert.equal(planner.settle(stoppedAt + 1), null);
  assert.equal(planner.step(stoppedAt + 1, 'step'), null);
  const resumeAt = stoppedAt + 30;
  planner.setPaused(false, resumeAt);
  const resumedArrival = animator.resume(resumeAt);
  planner.setMotionEnd(resumedArrival);
  assert.equal(planner.settle(resumedArrival - 1), null);
  assert.equal(planner.settle(resumedArrival), 'running');
});

test('route schedules the next objective once, after arrival, and cancels pending movement', () => {
  const route = new TargetQueue(target);
  route.replace([target, [360, 140, 250]]);
  assert.deepEqual(route.start(), target);
  assert.throws(() => route.replace([target, [NaN, 0, 0]]));
  assert.deepEqual(route.current(), target);
  assert.equal(route.takeNext(1000), null);
  route.scheduleNext(1000);
  assert.equal(route.takeNext(1179), null);
  assert.deepEqual(route.takeNext(1180), { point: [360, 140, 250] });
  assert.equal(route.takeNext(1200), null);
  route.scheduleNext(1200);
  route.stop();
  assert.equal(route.takeNext(1400), null);
});

test('a project file round-trips geometry, limits, solver, pose, target, route and mode', () => {
  const model = new RobotModel(robotConfig({ ...defaultRobot, baseHeight: 140, lengths: [230, 160, 90] }));
  model.setPose([181, 32, -40, 16].map((value) => value * RAD));
  const solver = { ...defaultSolver, tolerance: 0.05, maxIterations: 300 };
  const waypoints = [target, [100, 100, 100]];
  const text = writeProject({ model, solver, target, waypoints, mode: 'step' });
  const restored = readProject(text);
  assert.equal(restored.config.baseHeight, 140);
  assert.deepEqual(restored.config.lengths, [230, 160, 90]);
  assert.deepEqual(restored.config.limits, model.config.limits);
  assert.deepEqual(restored.solver, solver);
  assert.ok(Math.abs(restored.angles[0] / RAD + 179) < 1e-10);
  assert.deepEqual(restored.target, target);
  assert.deepEqual(restored.waypoints, waypoints);
  assert.equal(restored.mode, 'step');
});

test('invalid project files fail validation before touching the model', () => {
  const model = new RobotModel(config);
  const text = writeProject({ model, solver: defaultSolver, target, waypoints: [target], mode: 'auto' });
  const data = JSON.parse(text);
  for (const wrong of [{ ...data, version: 9 }, { ...data, target: ['1', 0, 0] },
    { ...data, poseDegrees: [0, 500, 0, 0] }, { ...data, robot: { ...data.robot, limits: [null, [], [], []] } },
    { ...data, solver: { ...data.solver, alpha: null } }]) {
    assert.throws(() => readProject(JSON.stringify(wrong)));
  }
  assert.throws(() => readProject('{'));
  assert.deepEqual(model.angles, config.initial);
});
