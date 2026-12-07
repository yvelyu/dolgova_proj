import { describe, expect, it } from 'vitest';
import { PoseTimeline } from '../src/robot/timeline.js';

describe('recorded joint-space trajectory', () => {
  it('seeks by elapsed time and interpolates a continuous periodic base angle', () => {
    const track = new PoseTimeline(1000, [3, 0, 0, 0]);
    track.record(1050, [3.1, 0.1, 0, 0]);
    track.record(1200, [3.2, 0.4, 0.3, 0]);
    expect(track.duration).toBe(200);
    track.seek(125).forEach((value, i) => expect(value).toBeCloseTo([3.15, 0.25, 0.15, 0][i], 12));
    expect(track.seek(-1)).toEqual([3, 0, 0, 0]);
    expect(track.seek(Infinity)).toEqual([3.2, 0.4, 0.3, 0]);
  });

  it('ignores repeated poses and resets an old recording', () => {
    const track = new PoseTimeline(100, [0, 0, 0, 0]);
    track.record(200, [0, 0, 0, 0]);
    expect(track.duration).toBe(0);
    track.record(300, [0, 1, 0, 0]);
    expect(track.duration).toBe(200);
    track.reset(400, [0, 1, 0, 0]);
    expect(track.duration).toBe(0);
    expect(track.seek(0)).toEqual([0, 1, 0, 0]);
  });
});
