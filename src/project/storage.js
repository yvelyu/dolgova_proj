import { isFiniteVector } from '../kinematics/vector.js';
import { solverConfig, defaultSolver } from '../kinematics/inverse.js';
import { clamp, displayedAngles, RAD, robotConfig } from '../robot/model.js';

const version = 1;
const solverKeys = Object.keys(defaultSolver);

export function writeProject({ model, solver, target, waypoints, mode }) {
  const { config, angles } = model;
  const robot = {
    baseHeight: config.baseHeight,
    lengths: config.lengths,
    initial: config.initial.map((angle) => angle / RAD),
    limits: config.limits.map((pair) => pair.map((angle) => angle / RAD)),
  };
  const options = Object.fromEntries(solverKeys.map((key) => [key, solver[key]]));
  const poseDegrees = displayedAngles(angles, config).map((value, i) => clamp(value, ...robot.limits[i]));
  return JSON.stringify({ version, robot, solver: options, poseDegrees, target, waypoints, mode }, null, 2);
}

export function readProject(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Файл проекта должен содержать корректный JSON.');
  }
  if (data?.version !== version) throw new Error('Версия файла проекта не поддерживается.');
  if (!data.robot || typeof data.robot !== 'object' || Array.isArray(data.robot)) throw new Error('В файле отсутствуют параметры робота.');
  const config = robotConfig(data.robot);
  if (!data.solver || !solverKeys.every((key) => Number.isFinite(data.solver[key]))) {
    throw new Error('В файле отсутствуют параметры решателя.');
  }
  const solver = solverConfig(Object.fromEntries(solverKeys.map((key) => [key, data.solver[key]])));
  if (!isFiniteVector(data.poseDegrees, 4)
      || data.poseDegrees.some((value, i) => value < data.robot.limits[i][0] || value > data.robot.limits[i][1])) {
    throw new Error('Сохранённая поза выходит за пределы суставов.');
  }
  if (!isFiniteVector(data.target, 3) || !Array.isArray(data.waypoints)
      || data.waypoints.some((point) => !isFiniteVector(point, 3))) {
    throw new Error('В файле заданы некорректные координаты цели или маршрута.');
  }
  if (!['auto', 'step'].includes(data.mode)) throw new Error('В файле указан неизвестный режим работы.');
  return { robot: data.robot, config, solver, angles: data.poseDegrees.map((value) => value * RAD),
    target: data.target, waypoints: data.waypoints, mode: data.mode };
}
