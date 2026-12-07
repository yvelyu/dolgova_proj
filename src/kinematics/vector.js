export function isFiniteVector(values, length) {
  if (!Array.isArray(values) || values.length !== length) return false;
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}
