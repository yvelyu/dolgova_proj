import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const metal = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
const casting = metal(0xb9c0c9, 0.34, 0.37);
const machined = metal(0xd0d5da, 0.45, 0.3);
const dark = metal(0x333840, 0.32, 0.44);
const slate = metal(0x67717e, 0.4, 0.34);
const alloy = metal(0x959fae, 0.44, 0.31);
const inset = metal(0x4a535e, 0.34, 0.36);
const indicator = new THREE.MeshBasicMaterial({ color: 0x78b78f });

function mesh(group, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  group.add(object);
  return object;
}

function box(group, width, depth, height, radius, material, x, y, z) {
  return mesh(group, new RoundedBoxGeometry(width, depth, height, 3, radius), material, x, y, z);
}

function cylinder(group, radius, height, material, x, y, z, axis = 'z', lower = radius) {
  const object = mesh(group, new THREE.CylinderGeometry(radius, lower, height, 48), material, x, y, z);
  if (axis === 'z') object.rotation.x = Math.PI / 2;
  if (axis === 'x') object.rotation.z = Math.PI / 2;
  return object;
}

function hinge(group, radius, depth, s) {
  cylinder(group, radius, depth, dark, 0, 0, 0, 'y');
  for (const sign of [-1, 1]) {
    const edge = sign * depth / 2;
    cylinder(group, radius * 0.92, 7 * s, alloy, 0, edge + sign * 2 * s, 0, 'y');
    cylinder(group, radius * 0.83, 4 * s, slate, 0, edge + sign * 6.5 * s, 0, 'y');
    cylinder(group, radius * 0.43, 3 * s, inset, 0, edge + sign * 9 * s, 0, 'y');
    cylinder(group, radius * 0.25, 3 * s, machined, 0, edge + sign * 11 * s, 0, 'y');
    for (let bolt = 0; bolt < 6; bolt++) {
      const a = bolt * Math.PI / 3;
      cylinder(group, 1.65 * s, 1.7 * s, machined, radius * 0.67 * Math.cos(a), edge + sign * 9 * s, radius * 0.67 * Math.sin(a), 'y');
    }
  }
}

function beam(group, length, width, height, s) {
  box(group, length * 0.96, width, height * 0.94, 12 * s, dark, length * 0.50, 0, -2 * s);
  box(group, length * 0.89, width * 1.02, height, 10 * s, casting, length * 0.49, 0, 2 * s);
  box(group, length * 0.67, width * 0.64, height * 0.15, 3 * s, alloy, length * 0.48, 0, height * 0.50);
  for (const sign of [-1, 1]) {
    box(group, length * 0.64, 2 * s, height * 0.23, 2 * s, inset, length * 0.50, sign * width * 0.51, 2 * s);
    box(group, length * 0.53, 2 * s, height * 0.10, 1 * s, slate, length * 0.50, sign * width * 0.53, 2 * s);
    for (const shift of [0.22, 0.78]) {
      cylinder(group, 2.45 * s, 2 * s, machined, length * shift, sign * width * 0.53, 2 * s, 'y');
    }
  }
}

export function makeRobotMeshes(config) {
  const { baseHeight: height, lengths } = config;
  const size = lengths.reduce((a, b) => a + b, 0) / 550;
  const s = Math.min(size, Math.min(...lengths) / 66);
  const root = new THREE.Group();
  const base = new THREE.Group();
  const pad = Math.max(5 * s, Math.min(height * 0.19, 18 * s));
  cylinder(base, 69 * s, pad * 0.32, dark, 0, 0, pad * 0.16);
  cylinder(base, 63 * s, pad * 0.68, slate, 0, 0, pad * 0.66, 'z', 67 * s);
  cylinder(base, 59 * s, 3 * s, alloy, 0, 0, pad, 'z', 62 * s);
  for (let i = 0; i < 6; i++) {
    const a = (i + 0.5) * Math.PI / 3;
    cylinder(base, 3.5 * s, 3.15 * s, machined, 53 * s * Math.cos(a), 53 * s * Math.sin(a), pad + 2 * s);
  }
  if (height > pad) cylinder(base, 37 * s, height - pad, casting, 0, 0, (height + pad) / 2, 'z', 46 * s);
  root.add(base);

  const frames = Array.from({ length: 5 }, () => {
    const frame = new THREE.Group();
    frame.matrixAutoUpdate = false;
    root.add(frame);
    return frame;
  });
  frames.forEach((frame, i) => { frame.name = i === 4 ? 'TCP' : 'J' + (i + 1); });
  cylinder(frames[0], 43 * s, 17 * s, dark, 0, 0, -31 * s);
  cylinder(frames[0], 41 * s, 9 * s, slate, 0, 0, -21 * s);
  box(frames[0], 57 * s, 62 * s, 31 * s, 9 * s, casting, 0, 0, -12 * s);
  box(frames[0], 22 * s, 2.5 * s, 4 * s, 1 * s, inset, 0, -31.4 * s, -16 * s);

  const joints = [frames[0], ...lengths.map((length, i) => {
    const frame = frames[i + 1];
    beam(frame, length, [54, 46, 28][i] * s, [43, 36, 24][i] * s, s);
    const housing = new THREE.Group();
    frame.add(housing);
    hinge(housing, [34, 28, 22][i] * s, [64, 51, 38][i] * s, s);
    return housing;
  })];

  const tip = frames[4];
  cylinder(tip, 9 * s, 15 * s, dark, -11 * s, 0, 0, 'x');
  cylinder(tip, 6 * s, 13 * s, machined, -7 * s, 0, 0, 'x');
  tip.add(new THREE.Mesh(new THREE.SphereGeometry(3.9 * s, 16, 10), indicator));

  return {
    root,
    setVisible(name, visible) {
      if (name === 'robot') root.visible = visible;
      if (name === 'tcp') tip.visible = visible;
      const index = ['j1', 'j2', 'j3', 'j4'].indexOf(name);
      if (index >= 0) joints[index].visible = visible;
    },
    setPose(pose) {
      frames.forEach((frame, i) => {
        frame.matrix.set(...pose.frames[i]);
        frame.matrixWorldNeedsUpdate = true;
      });
    },
    dispose() {
      root.traverse((object) => object.geometry?.dispose());
    },
  };
}
