import { expect, test } from 'vitest';
import { IKSession } from '../src/kinematics/inverse.js';
import { defaultRobot, robotConfig } from '../src/robot/model.js';
import { IterationHistory } from '../src/robot/history.js';
import { calculationSections } from '../src/ui/calculation.js';
import { exportCalculationReport } from '../src/project/calculationExport.js';

test('a recorded DLS system satisfies the actual scaled equations', () => {
  const config = robotConfig(defaultRobot);
  const session = new IKSession(config, config.initial, [430, 190, 285]);
  const initial = session.snapshot();
  const update = session.step();
  const { direction, before, increment } = update.diagnostics;
  expect(before).toBe(initial.pose);
  expect(update.calculationMs).toBeGreaterThanOrEqual(update.stepMs);
  for (const [i, row] of direction.scaledMatrix.entries()) {
    const solved = row.reduce((sum, value, j) => sum + value * direction.scaledSolution[j], 0);
    expect(solved).toBeCloseTo(direction.rhs[i], 11);
  }
  update.angles.forEach((value, i) => expect(value - initial.angles[i]).toBeCloseTo(increment[i], 12));
  expect(update.residual.norm).toBe(update.error);
  expect(calculationSections(update)).toHaveLength(14);
  const history = new IterationHistory();
  history.record(1, update);
  expect(history.find(1).snapshot).toBe(update);
  expect(exportCalculationReport(history.rows)).toContain('<math');
});
