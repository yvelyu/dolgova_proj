import * as THREE from 'three';
import { makeRobotMeshes } from './robotMeshes.js';
import { supportsGeometry } from './viewport.js';

export class HistoryPreview {
  constructor(host) {
    this.host = host;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xe4eeff, 0x4f5665, 2.4));
    const lamp = new THREE.DirectionalLight(0xf6f7ff, 2.7);
    lamp.position.set(1, -3, 5);
    this.scene.add(lamp);
    this.camera = new THREE.PerspectiveCamera(39, 1, 0.1, 3000);
    this.camera.up.set(0, 0, 1);
    new ResizeObserver(() => this.draw()).observe(host);
  }

  show(snapshot) {
    if (!supportsGeometry(snapshot.config)) {
      this.host.textContent = 'Поза доступна в матрицах. Размеры выходят за диапазон 3D.';
      return;
    }
    try {
      this.renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      this.host.textContent = '3D недоступно. Архивная поза показана численно.';
      return;
    }
    if (this.renderer.domElement.parentElement !== this.host) this.host.replaceChildren(this.renderer.domElement);
    if (this.config !== snapshot.config) {
      this.robot?.root.removeFromParent();
      this.robot?.dispose();
      this.config = snapshot.config;
      this.robot = makeRobotMeshes(this.config);
      this.scene.add(this.robot.root);
    }
    const size = Math.max(this.config.baseHeight, this.config.lengths.reduce((sum, length) => sum + length, 0));
    const center = new THREE.Vector3(...snapshot.pose.position).multiplyScalar(0.35);
    center.z = (this.config.baseHeight + center.z) * 0.6;
    this.camera.position.copy(center).add(new THREE.Vector3(1.15, -1.30, 0.87).multiplyScalar(size));
    this.camera.near = size * 0.001;
    this.camera.far = size * 8;
    this.camera.lookAt(center);
    this.robot.setPose(snapshot.pose);
    this.draw();
  }

  draw() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!this.renderer || !width || !height || !this.host.contains(this.renderer.domElement)) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
  }
}
