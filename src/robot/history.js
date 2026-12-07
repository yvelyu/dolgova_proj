export class IterationHistory {
  constructor(capacity = 600) {
    this.capacity = capacity;
    this.nextId = 1;
    this.clear();
  }

  clear() {
    this.rows = [];
  }

  record(run, snapshot) {
    const { status, phase, iteration, error, angles, pose, target } = snapshot;
    this.rows.push({ id: this.nextId++, run, status, phase, iteration, error, angles: [...angles],
      position: [...pose.position], target: [...target], snapshot });
    if (this.rows.length > this.capacity) this.rows.shift();
  }

  find(id) {
    return this.rows.find((row) => row.id === id);
  }

  toCSV() {
    const fields = ['run', 'iteration', 'status', 'phase', 'error_mm', 'x_mm', 'y_mm', 'z_mm',
      'target_x_mm', 'target_y_mm', 'target_z_mm', 'j1_deg', 'j2_deg', 'j3_deg', 'j4_deg'];
    const lines = this.rows.map((row) => [row.run, row.iteration, row.status, row.phase,
      row.error, ...row.position, ...row.target, ...row.angles.map((q) => q * 180 / Math.PI)].join(','));
    return [fields.join(','), ...lines].join('\r\n');
  }
}
