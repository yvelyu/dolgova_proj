// Column vectors, row-major matrices, lengths in mm and angles in radians.
function multiply(a, b) {
  const result = Array(16).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      for (let k = 0; k < 4; k++) result[row * 4 + col] += a[row * 4 + k] * b[k * 4 + col];
    }
  }
  return result;
}

function translation(x, y, z) {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
}

function rotateZ(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

// Positive pitch lifts +X towards +Z, about the local -Y axis.
function pitch(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}

const position = (m) => [m[3], m[7], m[11]];

export function forwardKinematics(q, { baseHeight, lengths }) {
  const base = translation(0, 0, baseHeight);
  const local = [multiply(base, rotateZ(q[0]))];
  for (let i = 1; i < 4; i++) {
    const offset = i === 1 ? 0 : lengths[i - 2];
    local.push(multiply(translation(offset, 0, 0), pitch(q[i])));
  }
  local.push(translation(lengths[2], 0, 0));

  const frames = [local[0]];
  for (let i = 1; i < local.length; i++) frames.push(multiply(frames[i - 1], local[i]));
  const toolMatrix = frames[4];
  const axes = [[0, 0, 1], ...frames.slice(0, 3).map((m) => [-m[1], -m[5], -m[9]])];
  // Form the levers from rotated links, avoiding subtraction of large world coordinates.
  const linkVectors = lengths.map((length, i) => [0, 4, 8].map((row) => length * frames[i + 1][row]));
  const distal = linkVectors[1].map((value, i) => value + linkVectors[2][i]);
  const full = linkVectors[0].map((value, i) => value + distal[i]);
  const rotation = [toolMatrix.slice(0, 3), toolMatrix.slice(4, 7), toolMatrix.slice(8, 11)];
  const elevation = q[1] + q[2] + q[3];
  const orientation = {
    yaw: Math.atan2(Math.sin(q[0]), Math.cos(q[0])),
    pitch: Math.atan2(Math.sin(elevation), Math.cos(elevation)),
    roll: 0,
    rotation,
  };
  return {
    local, frames, toolMatrix, orientation, axes, levers: [full, full, distal, linkVectors[2]],
    joints: frames.slice(0, 4).map(position),
    position: position(toolMatrix),
  };
}
