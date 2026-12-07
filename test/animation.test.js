import assert from 'node:assert/strict';
import { test } from 'vitest';
import { RAD } from '../src/robot/model.js';
import { DEFAULT_MOTION_LIMITS, PoseAnimator } from '../src/robot/animation.js';

const initial = [0, 0.3, -0.5, 0];
const goal = [0.8, -0.8, 0.18, 1.8];
const close = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-8));

function assertBounds(animator, from, to) {
  const { maxVelocity, maxAcceleration } = DEFAULT_MOTION_LIMITS;
  for (let now = from + 1; now <= to; now++) {
    const previous = animator.state(now - 1);
    const current = animator.state(now);
    current.velocities.forEach((velocity, i) => {
      assert.ok(Math.abs(velocity) <= maxVelocity + 1e-7);
      assert.ok(1000 * Math.abs(velocity - previous.velocities[i]) <= maxAcceleration + 1e-6);
      assert.ok(1000 * Math.abs(current.angles[i] - previous.angles[i]) <= maxVelocity + 1e-7);
    });
  }
}

test('joint samples use wall time, end at rest, and respect speed and acceleration limits', () => {
  const dense = new PoseAnimator(initial);
  const sparse = new PoseAnimator(initial);
  dense.setSpeed(2, 0);
  sparse.setSpeed(2, 0);
  const start = 80;
  const end = dense.move(goal, start);
  sparse.move(goal, start);
  assertBounds(dense, start, end + 4);
  close(dense.sample((start + end) / 2), sparse.sample((start + end) / 2));
  close(dense.sample(end), goal);
  close(dense.state(end).velocities, [0, 0, 0, 0]);
  close(dense.state(start).velocities, [0, 0, 0, 0]);
});

test('pause brakes smoothly, holds its pose, and resume reaches the original goal', () => {
  const animator = new PoseAnimator(initial);
  const end = animator.move(goal, 0);
  const now = end * 0.35;
  const before = animator.state(now);
  const stoppedAt = animator.pause(now);
  assert.ok(stoppedAt > now);
  close(animator.sample(now), before.angles);
  close(animator.state(now).velocities, before.velocities);
  assertBounds(animator, now, stoppedAt + 3);
  close(animator.sample(stoppedAt + 80), animator.sample(stoppedAt));
  close(animator.state(stoppedAt).velocities, [0, 0, 0, 0]);
  const resumedAt = stoppedAt + 320;
  const result = animator.resume(resumedAt);
  close(animator.sample(resumedAt), animator.sample(stoppedAt));
  assertBounds(animator, resumedAt, result + 3);
  close(animator.sample(result), goal);
});

test('retargeting reverses only after braking without jumping or overshooting the old endpoint', () => {
  const animator = new PoseAnimator(initial);
  const end = animator.move(goal, 0);
  const now = end * 0.55;
  const before = animator.state(now);
  const next = [-0.3, 0.8, -0.6, -0.4];
  const targetEnd = animator.move(next, now);
  close(animator.sample(now), before.angles);
  close(animator.state(now).velocities, before.velocities);
  assertBounds(animator, now, targetEnd + 4);
  for (let t = now; t < targetEnd; t += 2) {
    assert.ok(animator.sample(t)[0] <= goal[0] + 1e-10);
  }
  close(animator.sample(targetEnd), next);
});

test('playback speed changes duration without discontinuity or exceeding limits', () => {
  const slow = new PoseAnimator(initial);
  const fast = new PoseAnimator(initial);
  slow.setSpeed(0.5, 0);
  fast.setSpeed(2, 0);
  const slowEnd = slow.move(goal, 0);
  assert.ok(fast.move(goal, 0) < slowEnd);
  const now = slowEnd * 0.3;
  const before = slow.state(now);
  const end = slow.setSpeed(2, now);
  close(slow.sample(now), before.angles);
  close(slow.state(now).velocities, before.velocities);
  assert.ok(end < slowEnd);
  assertBounds(slow, now, end + 4);
  close(slow.sample(end), goal);
});

test('the periodic base crosses the seam by the short arc', () => {
  const start = [179 * RAD, 0, 0, 0];
  const animator = new PoseAnimator(start);
  const end = animator.move([-179 * RAD, 0, 0, 0], 0, 40, true);
  close(animator.sample(end / 2), [180 * RAD, 0, 0, 0]);
  close(animator.sample(end), [181 * RAD, 0, 0, 0]);
});
