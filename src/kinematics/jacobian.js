export function positionJacobian({ levers, axes }) {
  const columns = levers.map(([dx, dy, dz], i) => {
    const [a, b, c] = axes[i];
    return [b * dz - c * dy, c * dx - a * dz, a * dy - b * dx];
  });
  return [0, 1, 2].map((row) => columns.map((col) => col[row]));
}
