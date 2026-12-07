import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeRobotMeshes } from './robotMeshes.js';

const sceneColor = 0x25282d;
const axisColors = [0xcb777a, 0x79a88d, 0x7d9ecc];
const targetColor = 0x5895e8;
const xyz = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const trailCapacity = 2048;
const geometryKeys = ['robot', 'j1', 'j2', 'j3', 'j4', 'tcp'];
const cameraViews = {
  iso: [1, -1, 1], top: [0, -0.0001, 1], bottom: [0, -0.0001, -1],
  front: [0, -1, 0], back: [0, 1, 0], side: [1, 0, 0], left: [-1, 0, 0],
};

function disposeChildren(group) {
  for (const child of [...group.children]) {
    child.traverse((object) => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
    child.removeFromParent();
  }
}

export function supportsGeometry({ baseHeight, lengths }) {
  const reach = lengths.reduce((a, b) => a + b, 0);
  return Number.isFinite(Math.fround((baseHeight + reach) * 32))
    && Math.fround(Math.min(...lengths) * 0.001) > 0;
}

function line(points, material) {
  const object = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  if (material.isLineDashedMaterial) object.computeLineDistances();
  return object;
}

export class Viewport {
  constructor(host, { pick, preview, beginDrag, cancelDrag, onContextLoss }) {
    this.host = host;
    this.pick = pick;
    this.preview = preview;
    this.beginDrag = beginDrag;
    this.cancelDrag = cancelDrag;
    this.axisLabels = [...host.querySelectorAll('.axis-label')];
    this.jointLabels = [...host.querySelectorAll('.joint-label')];
    this.targetLabel = host.querySelector('.target-label');
    this.tcpLabel = host.querySelector('.tcp-label');
    this.handleLabels = ['x', 'y', 'z'].map((axis) => {
      const label = document.createElement('span');
      label.className = 'gizmo-label';
      label.dataset.dragAxis = axis;
      label.textContent = axis.toUpperCase();
      label.hidden = true;
      label.setAttribute('aria-hidden', 'true');
      host.append(label);
      return label;
    });
    this.waypointLabels = [];
    this.visibility = new Map();
    this.tcpPosition = new THREE.Vector3();
    this.jointPositions = Array.from({ length: 4 }, () => new THREE.Vector3());
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(sceneColor);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 8000);
    this.camera.up.set(0, 0, 1);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.07;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    this.canvas = canvas;
    canvas.setAttribute('aria-label', 'Интерактивная 3D-сцена. Координаты цели также доступны в форме.');
    host.prepend(canvas);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onContextLoss?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.dirty = true;
      onContextLoss?.(false);
    });

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.93;
    this.controls.mouseButtons.RIGHT = null;
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => {
      if (this.config && !this.settingView && this.host.dataset.view !== 'custom') this.publishView('custom');
    });
    this.scene.add(new THREE.HemisphereLight(0xf2f5fb, 0x727078, 2.2));
    this.sun = new THREE.DirectionalLight(0xf5f8ff, 2.65);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 1.25;
    this.fill = new THREE.DirectionalLight(0xc0cddd, 1.5);
    this.scene.add(this.sun, this.sun.target, this.fill);
    this.route = new THREE.Group();
    this.scene.add(this.route);
    this.routePoints = new THREE.Group();
    this.scene.add(this.routePoints);
    this.marker = new THREE.Group();
    this.markerBillboard = new THREE.Group();
    this.handles = new THREE.Group();
    this.marker.add(this.markerBillboard, this.handles);
    this.scene.add(this.marker);
    this.tether = line([new THREE.Vector3(), new THREE.Vector3()], new THREE.LineDashedMaterial({
      color: targetColor, dashSize: 9, gapSize: 7, transparent: true, opacity: 0.5,
    }));
    this.tether.frustumCulled = false;
    this.scene.add(this.tether);

    this.trailBuffer = new THREE.BufferAttribute(new Float32Array(trailCapacity * 3), 3);
    const trailGeometry = new THREE.BufferGeometry().setAttribute('position', this.trailBuffer);
    this.trail = new THREE.Line(trailGeometry,
      new THREE.LineBasicMaterial({ color: 0x77aeff, depthTest: false, transparent: true, opacity: 0.9, toneMapped: false }));
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 2;
    this.clearTrail();
    this.scene.add(this.trail);

    this.ray = new THREE.Raycaster();
    this.positioningPlane = new THREE.Plane(xyz[2], 0);
    this.target = [0, 0, 0];
    this.installGestures();
    this.installViewCube();
    this.resize = new ResizeObserver(() => {
      this.width = Math.max(1, host.clientWidth);
      this.height = Math.max(1, host.clientHeight);
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.width, this.height, false);
      this.dirty = true;
    });
    this.resize.observe(host);
  }

  configure(config) {
    this.config = config;
    this.reach = config.lengths.reduce((sum, length) => sum + length, 0);
    const reach = this.reach;
    if (this.robot) {
      this.scene.remove(this.robot.root);
      this.robot.dispose();
    }
    this.robot = makeRobotMeshes(config);
    geometryKeys.forEach((key) => this.robot.setVisible(key, this.isVisible(key)));
    this.scene.add(this.robot.root);
    this.replaceBackdrop();
    this.replaceMarker();
    this.camera.near = reach * 0.001;
    this.camera.far = Math.max(reach * 25, config.baseHeight + reach * 10);
    this.controls.minDistance = reach * 0.19;
    this.controls.maxDistance = reach * 8 + config.baseHeight;
    this.camera.updateProjectionMatrix();
    this.sun.position.set(-reach * 0.58, -reach * 0.78, config.baseHeight + 1.6 * reach);
    this.fill.position.set(reach * 0.9, reach * 0.65, config.baseHeight + reach * 0.95);
    const lightCamera = this.sun.shadow.camera;
    const shadowSize = reach + config.baseHeight * 0.35;
    Object.assign(lightCamera, { top: shadowSize, right: shadowSize, bottom: -shadowSize, left: -shadowSize,
      near: reach * 0.05, far: config.baseHeight + reach * 4 });
    lightCamera.updateProjectionMatrix();
    this.clearTrail();
    this.setTarget(this.target);
    this.resetCamera();
  }

  replaceBackdrop() {
    if (this.backdrop) {
      this.scene.remove(this.backdrop);
      this.backdrop.traverse((object) => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
    }
    this.backdrop = new THREE.Group();
    this.scene.add(this.backdrop);
    const desiredStep = this.reach / 11;
    const unit = 10 ** Math.floor(Math.log10(desiredStep));
    this.gridStep = unit * ([1, 2, 5, 10].find((factor) => desiredStep / unit <= factor) ?? 10);
    const minor = new THREE.GridHelper(this.gridStep * 90, 90, 0x434851, 0x3b414a);
    const major = new THREE.GridHelper(this.gridStep * 90, 18, 0x555d68, 0x505863);
    for (const [grid, opacity] of [[minor, 0.64], [major, 0.67]]) {
      grid.rotation.x = Math.PI / 2;
      grid.position.z = -this.reach * 0.002;
      grid.material.transparent = true;
      grid.material.opacity = opacity;
      grid.material.toneMapped = false;
      grid.material.depthWrite = false;
      this.backdrop.add(grid);
    }
    this.grid = [minor, major];
    this.grid.forEach((grid) => { grid.visible = this.isVisible('grid'); });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(this.reach * 16, this.reach * 16),
      new THREE.ShadowMaterial({ opacity: 0.22, depthWrite: false }));
    ground.position.z = -this.reach * 0.003;
    ground.receiveShadow = true;
    this.backdrop.add(ground);
    this.axes = new THREE.Group();
    this.axes.visible = this.isVisible('axes');
    this.backdrop.add(this.axes);
    this.axisEnds = axisColors.map((color, i) => {
      const end = xyz[i].clone().multiplyScalar(this.reach * [0.36, 0.40, 0.41][i]);
      this.axes.add(line([new THREE.Vector3(), end], new THREE.LineBasicMaterial({
        color, transparent: true, opacity: 0.85, toneMapped: false,
      })));
      return end;
    });
    const points = Array.from({ length: 97 }, (_, i) => {
      const a = i * Math.PI / 48;
      return new THREE.Vector3(this.reach * Math.cos(a), this.reach * Math.sin(a), this.reach * 0.0005);
    });
    // This ground projection bounds the XY reach, independent of joint limits or target height.
    this.workspace = line(points, new THREE.LineDashedMaterial({
      color: 0x7290ac, dashSize: this.reach * 0.027, gapSize: this.reach * 0.016,
      transparent: true, opacity: 0.57, toneMapped: false,
    }));
    this.workspace.visible = this.isVisible('workspace');
    this.backdrop.add(this.workspace);
    this.scene.fog = new THREE.Fog(sceneColor, this.reach * 1.75, this.reach * 4.7);
  }

  replaceMarker() {
    disposeChildren(this.markerBillboard);
    disposeChildren(this.handles);
    const unit = this.reach / 550;
    const highlight = new THREE.MeshBasicMaterial({ color: targetColor, fog: false, depthTest: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(8.5 * unit, 10.2 * unit, 40), highlight);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(3.1 * unit, 16, 10), highlight.clone());
    this.markerBillboard.add(ring, dot);
    ring.renderOrder = dot.renderOrder = 5;
    this.handleLength = 42 * unit;
    axisColors.forEach((color, i) => {
      const shaft = line([xyz[i].clone().multiplyScalar(5 * unit), xyz[i].clone().multiplyScalar(this.handleLength - 5 * unit)],
        new THREE.LineBasicMaterial({ color, depthTest: false, fog: false, toneMapped: false }));
      const head = new THREE.Mesh(new THREE.ConeGeometry(3.5 * unit, 8 * unit, 9),
        new THREE.MeshBasicMaterial({ color, depthTest: false, fog: false, toneMapped: false }));
      head.quaternion.setFromUnitVectors(xyz[1], xyz[i]);
      head.position.copy(xyz[i]).multiplyScalar(this.handleLength - 3.9 * unit);
      shaft.renderOrder = head.renderOrder = 4;
      this.handles.add(shaft, head);
    });
    this.hitRadius = 13;
  }

  resetCamera(top = false) {
    this.setView(top ? 'top' : 'iso');
  }

  setView(view) {
    const direction = cameraViews[view];
    if (!direction || !this.config) return;
    const r = this.reach;
    const height = this.config.baseHeight;
    const tall = Math.max(0, height - r * 0.45);
    const vertical = view === 'top' || view === 'bottom';
    const iso = view === 'iso';
    const aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
    const fit = Math.max(1, 1.27 / Math.max(0.5, aspect));
    const offset = new THREE.Vector3(...direction).normalize().multiplyScalar(
      (r * (iso ? 1.41 : vertical ? 1.95 : 1.5) + tall * 0.82) * fit);
    this.settingView = true;
    this.flushDamping();
    this.controls.target.set(r * (iso ? 0.49 : 0.26), r * (iso ? 0.225 : 0.115),
      vertical ? height * 0.5 : height + r * 0.17 - tall * 0.44);
    const maxPolar = this.controls.maxPolarAngle;
    if (view === 'bottom') this.controls.maxPolarAngle = Math.PI;
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    if (view !== 'bottom') this.controls.maxPolarAngle = Math.min(maxPolar, Math.PI * 0.93);
    this.settingView = false;
    this.publishView(view);
    this.dirty = true;
  }

  publishView(view) {
    this.host.dataset.view = view;
    this.host.dispatchEvent(new CustomEvent('viewchange', { detail: view }));
  }

  flushDamping() {
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = damping;
  }

  zoomBy(multiplier) {
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    this.flushDamping();
    const offset = this.camera.position.clone().sub(this.controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() * multiplier, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(offset.setLength(distance));
    this.controls.update();
    this.dirty = true;
  }

  setInteraction(mode) {
    this.panning = mode === 'pan';
    this.controls.mouseButtons.LEFT = this.panning ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    this.canvas.dataset.interaction = this.panning ? 'pan' : 'target';
  }

  installViewCube() {
    const cube = this.host.querySelector('#orientation-cube');
    this.cubeSolid = cube?.querySelector('.orientation-solid');
    if (!this.cubeSolid) return;
    this.cubeToWorld = new THREE.Matrix4().set(
      1, 0, 0, 0,
      0, 0, -1, 0,
      0, -1, 0, 0,
      0, 0, 0, 1,
    );
    this.cameraToCss = new THREE.Matrix4().makeScale(1, -1, 1);
    this.cubeRotation = new THREE.Matrix4();
    this.inverseCamera = new THREE.Quaternion();
    cube.addEventListener('click', (event) => {
      const face = event.target.closest('button[data-view]');
      if (face) this.setView(face.dataset.view);
    });
  }

  updateViewCube() {
    if (!this.cubeSolid) return;
    this.inverseCamera.copy(this.camera.quaternion).invert();
    this.cubeRotation.makeRotationFromQuaternion(this.inverseCamera).premultiply(this.cameraToCss).multiply(this.cubeToWorld);
    const values = this.cubeRotation.elements.map((n) => Math.round(n * 1e6) / 1e6);
    this.cubeSolid.style.transform = 'matrix3d(' + values.join(',') + ')';
  }

  isVisible(name) {
    return this.visibility.get(name) !== false;
  }

  setVisible(name, visible) {
    this.visibility.set(name, visible);
    if (geometryKeys.includes(name)) this.robot?.setVisible(name, visible);
    if (name === 'grid') this.grid?.forEach((grid) => { grid.visible = visible; });
    if (name === 'axes' && this.axes) this.axes.visible = visible;
    if (name === 'workspace' && this.workspace) this.workspace.visible = visible;
    if (name === 'targets') {
      this.routePoints.visible = visible;
      if (this.config) this.setTarget(this.target);
    }
    if (name === 'route') this.route.visible = visible;
    if (name === 'trail') this.trail.visible = visible;
    this.dirty = true;
  }

  toggleGrid() {
    const visible = !this.isVisible('grid');
    this.setVisible('grid', visible);
    return visible;
  }

  setPose(pose) {
    this.robot.setPose(pose);
    this.tcpPosition.fromArray(pose.position);
    this.jointPositions.forEach((position, i) => position.fromArray(pose.joints[i]));
    this.dirty = true;
  }

  clearTrail() {
    this.trailCount = 0;
    this.lastTrailPoint = null;
    this.trail.geometry.setDrawRange(0, 0);
    this.dirty = true;
  }

  appendTrail(point) {
    if (!this.config || !this.canDisplay(point)) return;
    const last = this.lastTrailPoint;
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) < this.reach * 0.001) return;
    if (this.trailCount === trailCapacity) {
      const drop = Math.floor(trailCapacity / 4);
      this.trailBuffer.array.copyWithin(0, drop * 3);
      this.trailCount -= drop;
    }
    this.trailBuffer.setXYZ(this.trailCount++, ...point);
    this.trailBuffer.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, this.trailCount);
    this.lastTrailPoint = [...point];
    this.dirty = true;
  }

  setTrail(points) {
    this.clearTrail();
    points.slice(-trailCapacity).forEach((point) => this.appendTrail(point));
  }

  canDisplay(point) {
    return point.every((value) => Math.abs(value) <= this.camera.far + this.config.baseHeight);
  }

  setTarget(point) {
    this.target = [...point];
    this.positioningPlane.constant = -point[2];
    this.marker.visible = this.tether.visible = this.isVisible('targets') && this.canDisplay(point);
    if (!this.marker.visible) {
      this.dirty = true;
      return;
    }
    this.marker.position.set(...point);
    const positions = this.tether.geometry.attributes.position;
    positions.setXYZ(0, point[0], point[1], 0);
    positions.setXYZ(1, ...point);
    positions.needsUpdate = true;
    const distances = this.tether.geometry.attributes.lineDistance;
    distances.setX(1, Math.abs(point[2]));
    distances.needsUpdate = true;
    this.dirty = true;
  }

  setRoute(points, active) {
    disposeChildren(this.route);
    disposeChildren(this.routePoints);
    this.waypointLabels.forEach(({ element }) => element.remove());
    this.waypointLabels = [];
    let segment = [];
    for (const waypoint of points) {
      if (this.canDisplay(waypoint.point)) segment.push(new THREE.Vector3(...waypoint.point));
      else {
        this.addRouteLine(segment);
        segment = [];
      }
    }
    this.addRouteLine(segment);
    points.forEach((waypoint, index) => {
      if (waypoint.id === active || !this.canDisplay(waypoint.point)) return;
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(this.reach * 0.009, 14, 10),
        new THREE.MeshBasicMaterial({ color: targetColor, toneMapped: false }));
      sphere.position.set(...waypoint.point);
      this.routePoints.add(sphere);
      const element = document.createElement('span');
      element.className = 'waypoint-label';
      element.textContent = 'P' + (index + 1);
      element.setAttribute('aria-hidden', 'true');
      element.hidden = true;
      this.host.append(element);
      this.waypointLabels.push({ element, position: sphere.position });
    });
    this.dirty = true;
  }

  addRouteLine(segment) {
    if (segment.length > 1) this.route.add(line(segment,
      new THREE.LineDashedMaterial({ color: 0x668ebd, transparent: true, opacity: 0.75,
        dashSize: this.reach * 0.022, gapSize: this.reach * 0.014, toneMapped: false })));
  }

  projection(point) {
    const projected = point.clone().project(this.camera);
    return { x: (projected.x / 2 + 0.5) * this.width, y: (0.5 - projected.y / 2) * this.height,
      visible: projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) < 0.97 && Math.abs(projected.y) < 0.95 };
  }

  label(element, point, rightMargin = 0, dx = 0, dy = 0) {
    const { x, y, visible } = this.projection(point);
    element.hidden = !visible;
    element.style.left = Math.max(6, Math.min(this.width - rightMargin, x + dx)) + 'px';
    element.style.top = (y + dy) + 'px';
  }

  placeTargetLabel() {
    const element = this.targetLabel;
    const { x, y, visible } = this.projection(this.marker.position);
    element.hidden = !this.marker.visible || !visible;
    if (element.hidden) return;
    const margin = 8;
    const width = element.offsetWidth, height = element.offsetHeight;
    const dx = Math.max(margin - x, Math.min(12, this.width - margin - x - width));
    const dy = y + 12 + height <= this.height - 30 ? 12 : Math.max(margin - y, -height - 12);
    // Keep the CSS anchor at the world projection while fitting the tag itself inside the pane.
    element.style.left = x + 'px';
    element.style.top = y + 'px';
    element.style.margin = '0';
    element.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  }

  render() {
    if (!this.controls.update() && !this.dirty) return;
    this.dirty = false;
    this.markerBillboard.quaternion.copy(this.camera.quaternion);
    this.renderer.render(this.scene, this.camera);
    this.placeTargetLabel();
    this.updateViewCube();
    this.axisLabels.forEach((label, i) => {
      if (this.axes.visible) this.label(label, this.axisEnds[i], 20, i === 2 ? 11 : 0);
      else label.hidden = true;
    });
    if (this.isVisible('robot') && this.isVisible('tcp')) this.label(this.tcpLabel, this.tcpPosition, 48);
    else this.tcpLabel.hidden = true;
    const offsets = [[-20, 23], [-23, -12], [-9, -18], [-10, -17]];
    this.jointLabels.forEach((label, i) => {
      if (this.isVisible('robot') && this.isVisible('j' + (i + 1))) {
        this.label(label, this.jointPositions[i], 32, ...offsets[i]);
      } else label.hidden = true;
    });
    for (const { element, position } of this.waypointLabels) {
      if (this.routePoints.visible) this.label(element, position, 22);
      else element.hidden = true;
    }
    this.handleLabels.forEach((label, i) => {
      const handle = this.projectedHandle(i);
      label.hidden = !handle;
      if (handle) {
        label.style.left = handle.end.x + 'px';
        label.style.top = handle.end.y + 'px';
      }
    });
  }

  pointerRay(event) {
    const rect = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    this.ray.setFromCamera(pointer, this.camera);
    return this.ray.ray;
  }

  planePoint(event, z) {
    const ray = this.pointerRay(event);
    if (Math.abs(ray.direction.z) < 0.015) return undefined;
    this.positioningPlane.constant = -z;
    const point = ray.intersectPlane(this.positioningPlane, new THREE.Vector3())?.toArray();
    return point?.every(Number.isFinite) ? point : undefined;
  }

  projectedHandle(index) {
    if (!this.marker.visible) return null;
    const start = this.projection(this.marker.position);
    const end = this.projection(this.marker.position.clone().addScaledVector(xyz[index], this.handleLength));
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSq = dx * dx + dy * dy;
    if (!start.visible || !end.visible || lengthSq < 144) return null;
    return { start, end, dx, dy, lengthSq };
  }

  hitHandle(event, rect) {
    if (!this.marker.visible || this.panning) return -1;
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let best = -1;
    let distance = 9;
    xyz.forEach((_, i) => {
      const handle = this.projectedHandle(i);
      if (!handle) return;
      const { start, dx, dy, lengthSq } = handle;
      const t = ((x - start.x) * dx + (y - start.y) * dy) / lengthSq;
      if (t < 0.52 || t > 1.31) return;
      const nearest = THREE.MathUtils.clamp(t, 0, 1);
      const miss = Math.hypot(x - start.x - nearest * dx, y - start.y - nearest * dy);
      if (miss < distance) {
        distance = miss;
        best = i;
      }
    });
    return best;
  }

  axisParameter(event, anchor, index) {
    const ray = this.pointerRay(event);
    const axis = xyz[index];
    const displacement = ray.origin.clone().sub(anchor);
    const alignment = ray.direction.dot(axis);
    const denominator = 1 - alignment * alignment;
    if (denominator < 1e-4) return undefined;
    return (axis.dot(displacement) - alignment * ray.direction.dot(displacement)) / denominator;
  }

  installGestures() {
    let gesture;
    const capture = { capture: true };
    const { canvas } = this;
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
      if (gesture || event.pointerType === 'touch' || (event.button !== 0 && event.button !== 2)) return;
      const pan = this.panning || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
      if (event.button === 0 && pan) return;
      const point = this.projection(this.marker.position);
      const rect = canvas.getBoundingClientRect();
      const hit = this.marker.visible && point.visible
        && Math.hypot(event.clientX - rect.left - point.x, event.clientY - rect.top - point.y) < this.hitRadius;
      const axis = event.button === 0 ? this.hitHandle(event, rect) : -1;
      const kind = event.button === 2 ? 'height' : axis >= 0 ? 'axis' : hit ? 'marker' : 'orbit';
      const mmPerPixel = this.camera.position.distanceTo(this.marker.position)
        * 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / this.height;
      gesture = { kind, id: event.pointerId, x: event.clientX, y: event.clientY,
        point: [...this.target], mmPerPixel, moved: false };
      if (kind === 'orbit') return;
      if (kind === 'marker') {
        gesture.planeStart = this.planePoint(event, gesture.point[2]);
        if (!gesture.planeStart) {
          gesture.kind = 'orbit';
          return;
        }
      }
      if (kind === 'axis') {
        gesture.axis = axis;
        gesture.anchor = new THREE.Vector3(...gesture.point);
        gesture.axisStart = this.axisParameter(event, gesture.anchor, axis);
      }
      event.stopImmediatePropagation();
      canvas.setPointerCapture(event.pointerId);
    }, capture);
    canvas.addEventListener('pointermove', (event) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const alreadyMoved = gesture.moved;
      gesture.moved ||= Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4;
      if (gesture.kind === 'orbit' || !gesture.moved) return;
      if (!alreadyMoved) this.beginDrag();
      if (gesture.kind === 'marker') {
        const positioned = this.planePoint(event, gesture.point[2]);
        if (positioned && gesture.planeStart) {
          this.preview(gesture.point.map((value, i) => value + positioned[i] - gesture.planeStart[i]));
        }
      } else if (gesture.kind === 'axis') {
        const index = gesture.axis;
        const parameter = this.axisParameter(event, gesture.anchor, index);
        if (Number.isFinite(parameter) && Number.isFinite(gesture.axisStart)) {
          const point = [...gesture.point];
          point[index] += parameter - gesture.axisStart;
          if (Number.isFinite(point[index])) this.preview(point);
        }
      } else {
        this.preview([gesture.point[0], gesture.point[1], gesture.point[2] + (gesture.y - event.clientY) * gesture.mmPerPixel]);
      }
    }, capture);
    canvas.addEventListener('pointerup', (event) => {
      if (!gesture || event.pointerId !== gesture.id) return;
      const { kind, moved, point } = gesture;
      gesture = undefined;
      if (kind === 'orbit') {
        if (!moved && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const picked = this.planePoint(event, point[2]);
          if (picked) this.pick(picked);
        }
      } else {
        event.stopImmediatePropagation();
        if (moved) this.pick(this.target);
      }
    }, capture);
    const cancel = (event) => {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (gesture.kind !== 'orbit') {
        event.stopImmediatePropagation();
        if (gesture.moved) this.cancelDrag(gesture.point);
      }
      gesture = undefined;
    };
    canvas.addEventListener('pointercancel', cancel, capture);
    canvas.addEventListener('lostpointercapture', cancel, capture);
  }
}
