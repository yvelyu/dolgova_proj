import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import { RobotModel, defaultRobot, robotConfig, RAD, clamp, nearestAngle } from './robot/model.js';
import { defaultSolver, IKSession, solverConfig } from './kinematics/inverse.js';
import { isFiniteVector } from './kinematics/vector.js';
import { PoseAnimator } from './robot/animation.js';
import { MotionPlanner } from './robot/planner.js';
import { TargetQueue } from './robot/targets.js';
import { PoseTimeline } from './robot/timeline.js';
import { IterationHistory } from './robot/history.js';
import { readProject, writeProject } from './project/storage.js';
import { exportCalculationJSON, exportCalculationReport } from './project/calculationExport.js';
import { supportsGeometry, Viewport } from './scene/viewport.js';
import { AppUI } from './ui/interface.js';

const model = new RobotModel(robotConfig(defaultRobot));
const animator = new PoseAnimator(model.angles);
const planner = new MotionPlanner();
const targets = new TargetQueue([430, 190, 285]);
targets.replace([[325, 10, 160], [430, 190, 285], [375, 260, 256], [290, 330, 175]]);
const history = new IterationHistory();
const timeline = new PoseTimeline(performance.now(), model.angles);
const events = [], visited = new Map(), errorSeries = [];
const bootTime = performance.now();

let solverOptions = defaultSolver;
let viewport, sceneReady = false;
let mode = 'auto', run = 0, selectedId = targets.points[1].id;
let pendingGoal, preview, fallbackStatus = 'idle', routeComplete = false;
let appliedAngles, projectRead = 0;
let paused = false, reviewing = false, replaying = false, replayClock = 0;
let motionActive = false;

const ui = new AppUI({
  solve, step, mode: setMode, editTarget, configure, joint: setJoint, reset: resetPose, pause: togglePause,
  addPoint, removePoint, selectPoint, clearRoute, route: toggleRoute,
  camera: (view) => viewport?.setView(view), zoom: (factor) => viewport?.zoomBy(factor),
  visibility: (object, visible) => viewport?.setVisible(object, visible),
  seek, replay: toggleReplay, speed: changeSpeed,
  clearHistory: () => { history.clear(); ui.renderHistory(history); },
  exportHistory: () => download(history.toCSV(), 'kinetica-iterations.csv', 'text/csv'),
  exportResults: () => download(exportCalculationJSON({ model, solver: solverOptions, target: targets.point, rows: history.rows }),
    'kinetica-results.json', 'application/json'),
  exportReport: () => download(exportCalculationReport(history.rows), 'kinetica-report.html', 'text/html'),
  findIteration: (id) => history.find(id),
  restoreIteration,
  exportProject, importProject,
});

try {
  viewport = new Viewport(document.getElementById('viewport'), {
    pick: (point) => {
      selectedId = null;
      begin(roundPick(point));
    },
    preview: (point) => {
      pendingGoal = roundPick(point);
      viewport?.setTarget(pendingGoal);
      ui.writeTarget(pendingGoal);
      ui.renderError(pendingGoal);
    },
    beginDrag: () => { stop(); updateStatus(); },
    cancelDrag: (point) => { setTarget(point); updateStatus(); },
    onContextLoss: (lost) => {
      if (sceneReady) ui.sceneStatus(lost ? 'Контекст WebGL потерян. Численный решатель доступен.' : '', viewport.gridStep);
    },
  });
  configureScene(model.config);
} catch (error) {
  viewport = undefined;
  console.warn('3D-сцена недоступна', error);
  ui.sceneStatus('WebGL 2 недоступен. Координаты, решатель и матрицы можно использовать без 3D-сцены.');
}

ui.writeSettings(defaultRobot, solverOptions);
setTarget(targets.point);
updatePose(model.angles);
updateRoute();
ui.renderHistory(history);
addEvent('Модель 4R готова', 'ok');
addEvent('Загружен маршрут · 4 точки');
previewTarget();
updateStatus();
requestAnimationFrame(frame);

function frame(now) {
  if (reviewing) {
    if (replaying) {
      const t = timeline.position + Math.max(0, now - replayClock) * animator.speed;
      replayClock = now;
      updatePose(timeline.seek(t));
      if (t >= timeline.duration) {
        replaying = false;
        animator.reset(model.angles);
      }
      updateTimeline();
    }
  } else {
    if (mode === 'auto' && !paused) applyPlan(planner.step(now, mode), now);
    const angles = animator.sample(now);
    if (angles !== appliedAngles) {
      updatePose(angles);
      timeline.record(now, angles);
      if (sceneReady) viewport.appendTrail(model.pose.position);
      updateTimeline();
    }
    const settled = planner.settle(now);
    if (settled) {
      if (settled === 'converged') {
        if (targets.active !== null) {
          visited.set(targets.active, timeline.duration);
          addEvent(pointName(targets.active) + ' достигнута', 'ok', now);
          targets.scheduleNext(now);
          updateRoute();
        } else {
          addEvent('Цель достигнута · ' + planner.plan.snapshot.iteration + ' итераций', 'ok', now);
        }
      }
      updateStatus(now);
    }
    if (!paused) {
      const next = targets.takeNext(now);
      if (next?.point) begin(next.point, true, now);
      if (next?.done) {
        routeComplete = true;
        addEvent('Маршрут завершён', 'ok', now);
        updateRoute();
        updateStatus(now);
      }
    }
    const moving = animator.moving(now);
    if (moving !== motionActive) {
      motionActive = moving;
      updateStatus(now);
    }
  }
  if (sceneReady) viewport.render();
  requestAnimationFrame(frame);
}

function updatePose(angles) {
  appliedAngles = angles;
  model.setPose(angles);
  if (sceneReady) viewport.setPose(model.pose);
  ui.renderPose(model, pendingGoal ?? targets.point);
}

function roundPick(point) {
  return point.map((value) => Number(value.toFixed(2)));
}

function setTarget(point) {
  targets.set(point);
  pendingGoal = undefined;
  if (sceneReady) viewport.setTarget(point);
  ui.writeTarget(point);
  ui.renderError(point);
}

function pointName(id) {
  return 'P' + (targets.points.findIndex((point) => point.id === id) + 1);
}

function updateRoute() {
  ui.renderRoute(targets, selectedId, visited);
  if (sceneReady) viewport.setRoute(targets.points, targets.active ?? selectedId);
}

function addEvent(text, level = 'info', now = performance.now()) {
  events.unshift({ text, level, time: Math.max(0, now - bootTime) });
  if (events.length > 200) events.pop();
  ui.renderEvents(events);
}

function updateTimeline() {
  ui.renderTimeline(timeline, replaying, !reviewing && (Boolean(targets.active) || paused
    || planner.plan?.snapshot.status === 'running' || animator.moving(performance.now())));
}

function updateStatus(now = performance.now()) {
  const { snapshot, recovering, settled } = planner.plan ?? {};
  const moving = !reviewing && animator.moving(now);
  let key = snapshot?.status ?? fallbackStatus;
  if (key === 'running') key = mode === 'step' ? 'waiting' : 'running';
  if (key === 'converged' && !settled && moving) key = 'moving';
  if (paused) key = 'paused';
  if (reviewing) key = 'replay';
  ui.renderStatus({ key, snapshot, mode, draft: pendingGoal !== undefined, paused: paused || (reviewing && !replaying),
    routeComplete, recovering, moving, pausable: paused || moving || (reviewing && timeline.duration > 0)
      || Boolean(targets.active) || snapshot?.status === 'running', preview, options: solverOptions });
  updateTimeline();
}

function beginRecording(now) {
  timeline.reset(now, animator.sample(now));
  if (visited.size) {
    visited.clear();
    updateRoute();
  }
  if (sceneReady) {
    viewport.clearTrail();
    viewport.appendTrail(model.pose.position);
  }
  updateTimeline();
}

function stop(stopRoute = true, now = performance.now()) {
  if (reviewing) animator.reset(model.angles);
  reviewing = replaying = paused = false;
  animator.brake(now);
  planner.cancel();
  routeComplete = false;
  fallbackStatus = 'idle';
  if (stopRoute) targets.stop();
  updateRoute();
}

function begin(point, onRoute = false, now = performance.now(), restoredAngles) {
  stop(!onRoute, now);
  if (!isFiniteVector(point, 3)) {
    fallbackStatus = 'invalid';
    updateStatus(now);
    return;
  }
  setTarget(point);
  if (!onRoute) beginRecording(now);
  preview = undefined;
  errorSeries.length = 0;
  run++;
  addEvent(targets.active ? 'Расчёт точки ' + pointName(targets.active) : 'Расчёт целевой позиции', 'info', now);
  if (restoredAngles) animator.move(restoredAngles, now, 0, model.config.periodicBase);
  applyPlan(planner.start(model.config, restoredAngles ?? animator.to, point, solverOptions, now), now, Boolean(restoredAngles));
}

function restoreIteration(row) {
  const { config, parameters, angles, target } = row.snapshot;
  if (config !== model.config) {
    const robot = { baseHeight: config.baseHeight, lengths: config.lengths,
      initial: config.initial.map((angle) => angle / RAD), limits: config.limits.map((pair) => pair.map((angle) => angle / RAD)) };
    applyConfiguration(robot, config, parameters, angles);
  } else {
    solverOptions = parameters;
  }
  selectedId = null;
  begin(target, false, performance.now(), angles);
  addEvent('Восстановлен расчёт ' + row.run + ', шаг ' + row.iteration, 'ok');
}

function applyPlan(plan, now, keepMovement = false) {
  if (!plan) return;
  const { snapshot, angles, duration } = plan;
  history.record(run, snapshot);
  ui.renderHistory(history, history.rows.at(-1));
  errorSeries.push(snapshot.error);
  ui.renderConvergence(errorSeries, false);
  ui.renderPlanned(snapshot.angles, model.config);
  planner.setMotionEnd(keepMovement ? animator.endsAt : animator.move(angles, now, duration, model.config.periodicBase));
  if (snapshot.status !== 'running' && snapshot.status !== 'converged') {
    targets.stop();
    updateRoute();
    const messages = { unreachable: 'Цель вне геометрических границ', numeric: 'Численная ошибка',
      stalled: 'Поиск без прогресса', limit: 'Лимит итераций' };
    addEvent(messages[snapshot.status], snapshot.status === 'limit' || snapshot.status === 'stalled' ? 'warn' : 'error', now);
  }
  updateStatus(now);
}

function previewTarget() {
  const calculation = new IKSession(model.config, model.angles, targets.point, solverOptions);
  const errors = [calculation.snapshot().error];
  while (calculation.status === 'running') errors.push(calculation.step().error);
  preview = calculation.snapshot();
  ui.renderConvergence(errors, true);
  ui.renderPlanned(preview.angles, model.config);
}

function solve(point) {
  if (paused && pendingGoal === undefined) {
    togglePause();
    return;
  }
  begin(point);
}

function step(point) {
  if (pendingGoal !== undefined || !planner.plan || routeComplete) begin(point);
  const now = performance.now();
  applyPlan(planner.step(now, mode), now);
}

function togglePause() {
  if (reviewing) {
    toggleReplay();
    return;
  }
  const now = performance.now();
  paused = !paused;
  planner.setPaused(paused, now);
  planner.setMotionEnd(paused ? animator.pause(now) : animator.resume(now));
  addEvent(paused ? 'Воспроизведение приостановлено' : 'Воспроизведение продолжено', paused ? 'warn' : 'info', now);
  updateStatus(now);
}

function setMode(value) {
  mode = value;
  updateStatus();
}

function editTarget() {
  const point = ui.readTarget();
  pendingGoal = point.some((value, i) => value !== targets.point[i]) ? point : undefined;
  if (isFiniteVector(point, 3)) {
    if (sceneReady) viewport.setTarget(point);
    ui.writeTarget(point, false);
    ui.renderError(point);
  }
  updateStatus();
}

function setJoint(index, value) {
  if (!Number.isFinite(value)) return;
  const now = performance.now();
  const destination = fallbackStatus === 'manual' ? [...animator.to] : [...animator.sample(now)];
  stop(true, now);
  const requested = clamp(value * RAD, ...model.config.limits[index]);
  destination[index] = index === 0 && model.config.periodicBase
    ? nearestAngle(requested, destination[0], model.config) : requested;
  beginRecording(now);
  animator.move(destination, now, 0, model.config.periodicBase);
  ui.renderPlanned(destination, model.config);
  fallbackStatus = 'manual';
  updateStatus(now);
}

function resetPose() {
  const now = performance.now();
  stop(true, now);
  beginRecording(now);
  animator.move(model.config.initial, now, 0, model.config.periodicBase);
  ui.renderPlanned(model.config.initial, model.config);
  addEvent('Возврат к начальной позе', 'info', now);
  updateStatus(now);
}

function configure(settings) {
  try {
    const config = robotConfig(settings.robot);
    applyConfiguration(settings.robot, config, solverConfig(settings.solver));
    addEvent('Параметры модели обновлены', 'ok');
  } catch (error) {
    ui.configError(error.message);
  }
}

function configureScene(config) {
  if (!viewport) return;
  sceneReady = supportsGeometry(config);
  if (!sceneReady) {
    ui.sceneStatus('Размеры выходят за числовой диапазон 3D-сцены. Матрицы и решатель доступны.');
    return;
  }
  viewport.configure(config);
  viewport.setTarget(targets.point);
  ui.sceneStatus('', viewport.gridStep);
}

function applyConfiguration(robot, config, solver, angles = config.initial) {
  stop();
  solverOptions = solver;
  model.configure(config);
  configureScene(config);
  animator.reset(angles);
  updatePose(angles);
  beginRecording(performance.now());
  visited.clear();
  updateRoute();
  ui.writeSettings(robot, solverOptions);
  ui.configError();
  previewTarget();
  updateStatus();
}

function addPoint(point) {
  if (!isFiniteVector(point, 3)) return;
  const active = targets.active !== null || planner.plan?.snapshot.status === 'running';
  if (!active) {
    stop();
    setTarget(point);
  }
  targets.add(point);
  selectedId = targets.points.at(-1).id;
  addEvent('Добавлена точка ' + pointName(selectedId));
  updateRoute();
  updateStatus();
}

function removePoint(id) {
  if (targets.active === id) stop();
  if (selectedId === id) selectedId = null;
  visited.delete(id);
  targets.remove(id);
  updateRoute();
  updateStatus();
}

function clearRoute() {
  if (targets.active !== null) stop();
  targets.replace([]);
  visited.clear();
  selectedId = null;
  routeComplete = false;
  updateRoute();
  addEvent('Маршрут очищен');
  updateStatus();
}

function selectPoint(id, fromTimeline) {
  const chosen = targets.points.find((point) => point.id === id);
  if (!chosen) return;
  selectedId = id;
  if (fromTimeline && visited.has(id) && targets.active === null) {
    seek(visited.get(id));
    updateRoute();
    return;
  }
  stop();
  setTarget(chosen.point);
  previewTarget();
  updateRoute();
  updateStatus();
}

function toggleRoute() {
  if (targets.active !== null) {
    stop();
    addEvent('Маршрут остановлен', 'warn');
    updateStatus();
    return;
  }
  const now = performance.now();
  stop(true, now);
  const point = targets.start();
  if (point) {
    visited.clear();
    beginRecording(now);
    addEvent('Маршрут запущен', 'info', now);
    begin(point, true, now);
  }
}

function seek(time) {
  if (timeline.duration < 1 || paused || targets.active !== null || planner.plan?.snapshot.status === 'running'
      || (!reviewing && animator.moving(performance.now()))) return;
  reviewing = true;
  replaying = false;
  updatePose(timeline.seek(time));
  animator.reset(model.angles);
  updateStatus();
}

function toggleReplay() {
  if (replaying) {
    replaying = false;
    animator.reset(model.angles);
  } else {
    seek(timeline.position >= timeline.duration ? 0 : timeline.position);
    if (reviewing) {
      replaying = true;
      replayClock = performance.now();
    }
  }
  updateStatus();
}

function changeSpeed(speed) {
  const now = performance.now();
  planner.setMotionEnd(animator.setSpeed(speed, now));
  if (replaying) replayClock = now;
  updateTimeline();
}

function exportProject() {
  if (!reviewing) updatePose(animator.sample(performance.now()));
  const text = writeProject({ model, solver: solverOptions, target: targets.point,
    waypoints: targets.points.map(({ point }) => point), mode });
  download(text, 'kinetica-4r.json', 'application/json');
  ui.projectMessage('Файл проекта сохранён.');
}

async function importProject(file) {
  const request = ++projectRead;
  let project;
  try {
    project = readProject(await file.text());
  } catch (error) {
    if (request === projectRead) ui.projectMessage(error.message, true);
    return;
  }
  if (request !== projectRead) return;
  applyConfiguration(project.robot, project.config, project.solver, project.angles);
  setTarget(project.target);
  targets.replace(project.waypoints);
  selectedId = targets.points.find(({ point }) => point.every((value, i) => value === project.target[i]))?.id ?? null;
  updateRoute();
  setMode(project.mode);
  ui.writeMode(project.mode);
  if (ui.settings.open) ui.settings.close();
  history.clear();
  ui.renderHistory(history);
  run = 0;
  addEvent('Проект открыт', 'ok');
  previewTarget();
  updateStatus();
  ui.projectMessage('Проект открыт.');
}

function download(content, name, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

