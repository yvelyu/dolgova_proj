export function positionError(target, position) {
  const vector = target.map((value, i) => value - position[i]);
  const norm = Math.hypot(...vector);
  return { vector, norm: Number.isFinite(norm) ? norm : null };
}
