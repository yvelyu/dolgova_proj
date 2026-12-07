import { displayedAngles, jointNames, RAD } from '../robot/model.js';
import { DLSInspector } from './dlsInspector.js';
import { changeIcon, hydrateIcons } from './icons.js';
import { bindLayout } from './layout.js';
import { ConvergencePlot } from './convergence.js';
import { positionError } from '../kinematics/error.js';

const byId = (id) => document.getElementById(id);
const decimals = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
export const format = (value) => Number.isFinite(value)
  ? Math.abs(value) >= 1e5 ? value.toExponential(2) : decimals.format(Math.abs(value) < 0.005 ? 0 : value) : '—';
const rounded = (value) => Number(value.toFixed(5));
const valueOf = (form, name) => form.elements.namedItem(name).valueAsNumber;
const change = (element, text) => { if (element.textContent !== String(text)) element.textContent = text; };

const statuses = {
  idle: ['Ожидание запуска', 'Выберите цель или запустите маршрут.'],
  running: ['Расчёт DLS', 'Решатель уточняет углы суставов.'],
  paused: ['Пауза', 'Воспроизведение остановлено.'],
  waiting: ['Готов к итерации', 'Нажмите кнопку следующей итерации.'],
  moving: ['Движение TCP', 'Робот завершает перемещение.'],
  replay: ['Просмотр записи', 'Поза показана по временной шкале.'],
  converged: ['Цель достигнута', 'Ошибка позиционирования в пределах допуска.'],
  unreachable: ['Цель вне геометрических границ', 'Точка лежит за пределами геометрической досягаемости.'],
  stalled: ['Поиск без прогресса', 'Достижимость цели не определена.'],
  limit: ['Лимит итераций', 'Достижимость цели не определена.'],
  numeric: ['Численная ошибка', 'Достижимость не определена при доступной точности.'],
  invalid: ['Проверьте координаты', 'Для X, Y и Z нужны числовые значения.'],
  manual: ['Ручное управление', 'Положение вычисляется по углам суставов.'],
};
const viewNames = { iso: 'Изометрия', front: 'Спереди', side: 'Сбоку', top: 'Сверху',
  back: 'Сзади', left: 'Слева', bottom: 'Снизу', custom: 'Свободный вид' };
const treeRows = {
  'robot-tree': [['robot', 'Корпус', 'box'], ...jointNames.map((name, i) => ['j' + (i + 1), name, null, 'J' + (i + 1)]),
    ['tcp', 'Наконечник', null, 'TCP']],
  'workspace-tree': [['workspace', 'Граница XY', 'circle-dashed'], ['grid', 'Сетка', 'grid-2x2'], ['axes', 'Оси XYZ', 'axis-3d']],
  'route-tree': [['route', 'Маршрут 1', 'route'], ['trail', 'Траектория TCP', 'activity']],
};

function timecode(milliseconds) {
  const ticks = Math.floor(milliseconds / 10);
  return [Math.floor(ticks / 6000), Math.floor(ticks / 100) % 60].map((n) => String(n).padStart(2, '0')).join(':')
    + '.' + String(ticks % 100).padStart(2, '0');
}

function visibilityRow([key, name, icon, code]) {
  const symbol = code ? '<span class="node-code">' + code + '</span>' : '<i data-lucide="' + icon + '"></i>';
  const label = (code ? code + ' ' : '') + name;
  return '<div class="tree-row">' + symbol + '<span class="node-name">' + name + '</span><button type="button" class="icon-button visibility" data-visibility="'
    + key + '" aria-pressed="true" aria-label="Видимость: ' + label + '" title="Видимость: ' + label + '"><i data-lucide="eye"></i></button></div>';
}

export class AppUI {
  constructor(actions) {
    this.actions = actions;
    this.targetForm = byId('target-form');
    this.configForm = byId('config-form');
    this.settings = byId('settings-dialog');
    this.dialog = byId('matrix-dialog');
    this.matrix = byId('matrix-select');
    this.routeList = byId('route-list');
    this.historyRows = byId('history-rows');
    this.actualCoordinates = [...document.querySelectorAll('#tcp-value output')];
    this.actualAngles = [...document.querySelectorAll('#angles-actual output')];
    this.plannedAngles = [...document.querySelectorAll('#angles-planned output')];
    this.deltaAngles = [...document.querySelectorAll('#angles-delta output')];
    this.inspector = new DLSInspector(actions.restoreIteration);
    this.chart = new ConvergencePlot(byId('convergence-plot'));
    this.buildJointForms();
    for (const [id, rows] of Object.entries(treeRows)) byId(id).innerHTML = rows.map(visibilityRow).join('');
    this.targetVisibility = true;
    bindLayout();
    this.bindEvents();
    hydrateIcons();
  }

  buildJointForms() {
    byId('joint-controls').innerHTML = jointNames.map((name, i) => [
      '<div class="joint-control">',
      '<label for="slider-' + i + '"><b>J' + (i + 1) + '</b>' + name + '</label>',
      '<input id="joint-' + i + '" type="number" step="any" aria-label="Угол J' + (i + 1) + '">',
      '<input id="slider-' + i + '" type="range" step="any">',
      '<small id="range-' + i + '"></small>',
      '</div>',
    ].join('')).join('');
    byId('angle-settings').innerHTML = '<span></span><span>Старт</span><span>Мин.</span><span>Макс.</span>' +
      jointNames.map((_, i) => '<b>J' + (i + 1) + '</b>' + ['initial', 'min', 'max'].map((key, k) =>
        '<input type="number" name="' + key + i + '" aria-label="J' + (i + 1) + ' ' + ['начальный угол', 'минимум', 'максимум'][k] + '" step="any" required>').join('')).join('');
    this.sliders = jointNames.map((_, i) => byId('slider-' + i));
    this.angleInputs = jointNames.map((_, i) => byId('joint-' + i));
  }

  bindEvents() {
    const a = this.actions;
    this.targetForm.addEventListener('submit', (event) => {
      event.preventDefault();
      a.solve(this.readTarget());
    });
    this.targetForm.addEventListener('input', () => a.editTarget());
    document.querySelectorAll('input[name="mode"]').forEach((input) => input.addEventListener('change', () => a.mode(input.value)));
    this.configForm.addEventListener('submit', (event) => {
      event.preventDefault();
      a.configure(this.readSettings());
    });
    document.querySelectorAll('[role="tablist"]').forEach((list) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => this.selectTab(tab));
        tab.addEventListener('keydown', (event) => {
          const index = { ArrowLeft: (i + tabs.length - 1) % tabs.length, ArrowRight: (i + 1) % tabs.length,
            Home: 0, End: tabs.length - 1 }[event.key];
          if (index === undefined) return;
          event.preventDefault();
          this.selectTab(tabs[index]);
          tabs[index].focus();
        });
      });
    });
    this.sliders.forEach((input, i) => input.addEventListener('input', () => a.joint(i, input.valueAsNumber)));
    this.angleInputs.forEach((input, i) => {
      input.addEventListener('input', () => {
        if (input.validity.valid && Number.isFinite(input.valueAsNumber)) a.joint(i, input.valueAsNumber);
      });
      input.addEventListener('keydown', (event) => { if (event.key === 'Enter') input.blur(); });
    });
    byId('open-settings').addEventListener('click', () => this.openSettings('tab-config'));
    byId('edit-joints').addEventListener('click', () => this.openSettings('tab-joints'));
    byId('step').addEventListener('click', () => a.step(this.readTarget()));
    byId('pause').addEventListener('click', a.pause);
    byId('reset-pose').addEventListener('click', a.reset);
    byId('add-point').addEventListener('click', () => {
      if (this.targetForm.reportValidity()) a.addPoint(this.readTarget());
    });
    byId('run-route').addEventListener('click', a.route);
    byId('clear-route').addEventListener('click', a.clearRoute);
    const tree = byId('scene-panel');
    for (const area of [this.routeList, tree, byId('timeline-points')]) {
      area.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        const { id, action, visibility } = button?.dataset ?? {};
        if (action === 'remove') a.removePoint(Number(id));
        if (action === 'select') a.selectPoint(Number(id), area === byId('timeline-points'));
        if (visibility) {
          const visible = button.getAttribute('aria-pressed') !== 'true';
          if (visibility === 'targets') this.targetVisibility = visible;
          button.setAttribute('aria-pressed', visible);
          changeIcon(button, visible ? 'eye' : 'eye-off');
          a.visibility(visibility, visible);
        }
      });
    }
    const cameraView = byId('camera-view');
    cameraView.addEventListener('change', () => a.camera(cameraView.value));
    byId('viewport').addEventListener('viewchange', ({ detail }) => {
      cameraView.value = detail;
      change(byId('view-label'), viewNames[detail] ?? viewNames.custom);
    });
    byId('zoom-in').addEventListener('click', () => a.zoom(0.82));
    byId('zoom-out').addEventListener('click', () => a.zoom(1.22));
    byId('reset-camera').addEventListener('click', () => a.camera('iso'));
    const fullscreen = byId('fullscreen');
    fullscreen.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await byId('app').requestFullscreen();
      } catch {
        this.projectMessage('Полноэкранный режим недоступен.', true);
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const enabled = Boolean(document.fullscreenElement);
      fullscreen.setAttribute('aria-pressed', enabled);
      fullscreen.title = enabled ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим';
      fullscreen.setAttribute('aria-label', fullscreen.title);
      changeIcon(fullscreen, enabled ? 'minimize' : 'maximize');
    });
    byId('timeline-slider').addEventListener('input', (event) => a.seek(event.target.valueAsNumber));
    byId('timeline-start').addEventListener('click', () => a.seek(0));
    byId('timeline-end').addEventListener('click', () => a.seek(Infinity));
    byId('timeline-play').addEventListener('click', a.replay);
    byId('playback-speed').addEventListener('change', (event) => a.speed(Number(event.target.value)));
    byId('history-clear').addEventListener('click', a.clearHistory);
    byId('history-export').addEventListener('click', a.exportHistory);
    byId('results-export').addEventListener('click', a.exportResults);
    byId('report-export').addEventListener('click', a.exportReport);
    byId('show-calculations').addEventListener('click', () => this.inspector.open(null, true));
    byId('show-telemetry').addEventListener('click', () => byId('telemetry-dialog').showModal());
    this.historyRows.addEventListener('click', (event) => {
      const row = event.target.closest('[data-iteration]');
      if (row) {
        const entry = a.findIteration(Number(row.dataset.iteration));
        if (entry) this.inspector.open(entry, true);
      }
    });
    byId('show-dls').addEventListener('click', () => this.inspector.open());
    byId('show-matrices').addEventListener('click', () => {
      this.renderMatrix();
      this.dialog.showModal();
    });
    this.matrix.addEventListener('change', () => this.renderMatrix());
    byId('save-project').addEventListener('click', a.exportProject);
    const file = byId('project-file');
    byId('open-project').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      if (file.files[0]) a.importProject(file.files[0]);
      file.value = '';
    });
  }

  selectTab(tab) {
    tab.parentElement.querySelectorAll('[role="tab"]').forEach((item) => {
      const selected = item === tab;
      item.setAttribute('aria-selected', selected);
      item.tabIndex = selected ? 0 : -1;
      byId(item.getAttribute('aria-controls')).hidden = !selected;
    });
  }

  openSettings(id) {
    this.selectTab(byId(id));
    if (!this.settings.open) this.settings.showModal();
  }

  readTarget() { return ['x', 'y', 'z'].map((key) => valueOf(this.targetForm, key)); }

  writeMode(mode) {
    document.querySelectorAll('input[name="mode"]').forEach((input) => { input.checked = input.value === mode; });
  }

  projectMessage(text, error = false) {
    const message = byId('project-message');
    message.hidden = false;
    message.textContent = text;
    message.dataset.error = error;
    if (this.settings.open && error) this.inlineProjectMessage(text);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { message.hidden = true; }, 5500);
  }

  inlineProjectMessage(text) {
    const panel = byId('panel-project');
    let note = panel.querySelector('.form-error');
    if (!note) {
      note = document.createElement('p');
      note.className = 'form-error';
      note.setAttribute('role', 'alert');
      panel.append(note);
    }
    note.textContent = text;
  }

  writeTarget(point, syncForm = true) {
    if (syncForm) ['x', 'y', 'z'].forEach((key, i) => { this.targetForm.elements.namedItem(key).value = point[i]; });
    change(byId('target-label-value'), point.map(format).join(' · '));
  }

  readSettings() {
    const val = (key) => valueOf(this.configForm, key);
    const joints = [0, 1, 2, 3];
    return {
      robot: { baseHeight: val('baseHeight'), lengths: [0, 1, 2].map((i) => val('length' + i)),
        initial: joints.map((i) => val('initial' + i)), limits: joints.map((i) => [val('min' + i), val('max' + i)]) },
      solver: { tolerance: val('tolerance'), damping: val('damping'), alpha: val('alpha'),
        maxDelta: val('maxDelta') * RAD, maxIterations: val('maxIterations') },
    };
  }

  writeSettings(robot, solver) {
    const entries = { baseHeight: robot.baseHeight, ...solver, maxDelta: solver.maxDelta / RAD };
    robot.lengths.forEach((length, i) => { entries['length' + i] = length; });
    robot.limits.forEach(([min, max], i) => {
      entries['initial' + i] = robot.initial[i];
      entries['min' + i] = min;
      entries['max' + i] = max;
      for (const input of [this.sliders[i], this.angleInputs[i]]) {
        input.min = min;
        input.max = max;
        input.disabled = min === max;
      }
      byId('range-' + i).textContent = min + '…' + max + '°';
    });
    for (const [key, val] of Object.entries(entries)) this.configForm.elements.namedItem(key).value = val;
  }

  configError(message = '') {
    const element = byId('config-error');
    element.textContent = message;
    element.hidden = !message;
  }

  sceneStatus(message, gridStep) {
    const element = byId('webgl-message');
    element.hidden = !message;
    element.textContent = message;
    for (const id of ['camera-view', 'reset-camera', 'zoom-in', 'zoom-out']) byId(id).disabled = Boolean(message);
    if (gridStep !== undefined) byId('grid-step').textContent =
      'Сетка ' + new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 4 }).format(gridStep) + ' мм';
  }

  renderPose(model, goal) {
    const { pose, angles, config } = model;
    this.pose = pose;
    this.actualCoordinates.forEach((item, i) => change(item, format(pose.position[i])));
    const orientation = [pose.orientation.yaw, pose.orientation.pitch, pose.orientation.roll].map((value) => format(value / RAD) + '°');
    byId('orientation-value').innerHTML = orientation.map((value, i) => '<span><b>' + ['Курс', 'Тангаж', 'Крен'][i] + '</b> ' + value + '</span>').join('');
    const jointAngles = displayedAngles(angles, config);
    jointAngles.forEach((angle, i) => {
      change(this.actualAngles[i], format(angle) + '°');
      if (document.activeElement !== this.sliders[i] && this.sliders[i].valueAsNumber !== angle) this.sliders[i].value = angle;
      if (document.activeElement !== this.angleInputs[i] && this.angleInputs[i].valueAsNumber !== rounded(angle)) this.angleInputs[i].value = rounded(angle);
    });
    this.renderError(goal);
    if (this.dialog.open) this.renderMatrix();
  }

  renderError(goal) {
    const error = this.pose && goal ? positionError(goal, this.pose.position) : null;
    change(byId('error-value'), format(error?.norm));
    change(byId('metric-goal'), goal?.map(format).join(' / ') ?? '—');
    change(byId('metric-position'), this.pose?.position.map(format).join(' / ') ?? '—');
    change(byId('metric-error-vector'), error?.vector.map(format).join(' / ') ?? '—');
    change(byId('metric-error-norm'), format(error?.norm));
  }

  renderPlanned(angles, config) {
    const degrees = angles && displayedAngles(angles, config);
    this.plannedAngles.forEach((output, i) => change(output, degrees ? format(degrees[i]) + '°' : '—'));
  }

  renderMatrix() {
    const [frame, index] = this.matrix.value.split('-');
    const matrix = (frame === 'world' ? this.pose.frames : this.pose.local)[Number(index)];
    byId('matrix-output').innerHTML = matrix.map((value) => '<span>' + format(value) + '</span>').join('');
    byId('joint-coordinates').innerHTML = [...this.pose.joints, this.pose.position].map((point, i) =>
      '<tr><td>' + (i === 4 ? 'TCP' : 'J' + (i + 1)) + '</td>' +
      point.map((value) => '<td>' + format(value) + '</td>').join('') + '</tr>').join('');
  }

  renderStatus({ key, snapshot, mode, draft, paused, routeComplete, recovering, moving, pausable, preview, options }) {
    const [title, detail] = statuses[key];
    byId('solver-status').dataset.status = key;
    change(byId('status-title'), routeComplete ? 'Маршрут завершён' : title);
    byId('status-title').title = detail;
    change(byId('status-detail'), recovering ? detail + ' Робот возвращается к лучшей найденной позе.'
      : snapshot?.phase === 'search' && key === 'running' ? 'Проверяется другая конфигурация.' : detail);
    change(byId('iteration-value'), snapshot?.iteration ?? 0);
    change(byId('solver-error'), format(snapshot?.error));
    const info = snapshot?.diagnostics;
    this.deltaAngles.forEach((output, i) => change(output, info?.increment ? format(info.increment[i] / RAD) + '°' : '—'));
    change(byId('metric-solver-error'), format(snapshot?.error));
    change(byId('metric-solver-vector'), snapshot?.residual.vector.map(format).join(' / ') ?? '—');
    change(byId('metric-calculation'), Number.isFinite(snapshot?.calculationMs) ? snapshot.calculationMs.toFixed(3) : '—');
    change(byId('metric-step-time'), Number.isFinite(snapshot?.stepMs) ? snapshot.stepMs.toFixed(3) : '—');
    change(byId('metric-damping'), format(options?.damping) + ' / ' + format(info?.direction?.effectiveDamping));
    change(byId('metric-tolerance'), options ? '‖e‖₂ ≤ ' + options.tolerance : '—');
    change(byId('metric-iterations'), snapshot?.iteration ?? 0);
    change(byId('metric-status'), routeComplete ? 'Маршрут завершён' : title);
    change(byId('movement-type'), key === 'replay' ? 'Запись' : key === 'manual' ? 'Ручное'
      : snapshot?.phase === 'search' ? 'Поиск позы' : 'По суставам');
    change(byId('solve-label'), mode === 'step' ? 'Подготовить' : 'Запуск');
    const pause = byId('pause');
    pause.disabled = !pausable;
    pause.setAttribute('aria-pressed', String(paused));
    change(byId('pause-label'), paused ? 'Продолжить' : 'Пауза');
    changeIcon(pause, paused ? 'play' : 'pause');
    const step = byId('step');
    step.hidden = mode !== 'step';
    step.disabled = !draft && (moving || paused || Boolean(snapshot && snapshot.status !== 'running' && !routeComplete));
    this.inspector.update(snapshot ?? preview);
  }

  renderConvergence(errors, preview) {
    change(byId('plot-mode'), preview ? 'Предпросмотр' : 'Итерации');
    this.chart.update(errors);
  }

  renderRoute({ points, active }, selected, visited) {
    const current = active ?? selected;
    change(byId('route-count'), points.length);
    change(byId('tree-count'), points.length);
    byId('route-empty').hidden = points.length > 0;
    this.routeList.innerHTML = points.map(({ id, point }, i) => '<tr class="' + (id === current ? 'selected ' : '') + (visited.has(id) ? 'arrived' : '') + '">'
      + '<td><i class="point-mark"></i><button type="button" class="point-link" data-action="select" data-id="' + id + '" aria-label="Выбрать точку ' + (i + 1)
      + '" aria-current="' + (id === current) + '">P' + (i + 1) + '</button></td>' + point.map((value) => '<td>' + format(value) + '</td>').join('')
      + '<td><button class="remove-point icon-button" type="button" data-action="remove" data-id="' + id + '" aria-label="Удалить точку ' + (i + 1) + '"><i data-lucide="x"></i></button></td></tr>').join('');
    byId('points-tree').innerHTML = visibilityRow(['targets', 'Маркеры', 'map-pin']) + (points.length ? points.map(({ id }, i) =>
      '<div class="tree-row' + (id === current ? ' selected' : '') + '"><span class="tree-port"></span><button class="point-link" type="button" data-action="select" data-id="' + id
      + '" aria-current="' + (id === current) + '">P' + (i + 1) + '</button></div>').join('') : '<p class="tree-empty">Нет точек</p>');
    byId('points-tree').querySelector('[data-visibility]').setAttribute('aria-pressed', String(this.targetVisibility));
    if (!this.targetVisibility) byId('points-tree').querySelector('[data-visibility] i').dataset.lucide = 'eye-off';
    byId('timeline-points').innerHTML = points.map(({ id }, i) => '<button type="button" class="' + (visited.has(id) ? 'arrived' : '')
      + '" data-action="select" data-id="' + id + '" aria-current="' + (id === current) + '">P' + (i + 1) + '</button>').join('');
    const run = byId('run-route');
    run.disabled = points.length === 0;
    byId('clear-route').disabled = points.length === 0;
    change(byId('route-label'), active === null ? 'Запустить маршрут' : 'Остановить маршрут');
    changeIcon(run, active === null ? 'play' : 'pause');
    hydrateIcons();
  }

  renderTimeline(timeline, playing, busy) {
    const slider = byId('timeline-slider');
    const empty = timeline.duration < 1;
    slider.max = Math.max(1, Math.ceil(timeline.duration));
    slider.value = Math.round(timeline.position);
    slider.disabled = empty || busy;
    change(byId('timeline-clock'), timecode(timeline.position));
    change(byId('timeline-duration'), '/ ' + timecode(timeline.duration));
    for (const id of ['timeline-start', 'timeline-end', 'timeline-play']) byId(id).disabled = empty || busy;
    const play = byId('timeline-play');
    play.title = playing ? 'Приостановить запись' : 'Воспроизвести запись';
    play.setAttribute('aria-label', play.title);
    changeIcon(play, playing ? 'pause' : 'play');
  }

  renderEvents(events) {
    for (const [id, entries] of [['event-log', events], ['event-preview', events.slice(0, 4)]]) {
      byId(id).replaceChildren(...entries.map(({ time, text, level }) => {
        const item = document.createElement('li');
        const stamp = document.createElement('time');
        const content = document.createElement('span');
        stamp.textContent = timecode(time);
        content.textContent = text;
        content.className = 'event-' + level;
        item.append(stamp, content);
        return item;
      }));
    }
  }

  renderHistory(history, latest) {
    const count = history.rows.length;
    change(byId('history-count'), count);
    byId('history-clear').disabled = byId('history-export').disabled = count === 0;
    byId('report-export').disabled = count === 0;
    if (!count) {
      this.historyRows.innerHTML = '<tr><td class="empty-note" colspan="11">Журнал заполняется после запуска.</td></tr>';
      return;
    }
    if (count === 1) this.historyRows.replaceChildren();
    const row = this.historyRows.insertRow(0);
    const { id, run, status, phase, iteration, error, position, angles } = latest;
    const state = status !== 'running' ? statuses[status][0] : phase === 'search' ? 'Перезапуск' : 'DLS';
    row.dataset.iteration = id;
    row.insertCell().textContent = run;
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'history-link';
    action.textContent = iteration;
    action.setAttribute('aria-label', 'Открыть расчёт ' + run + ', шаг ' + iteration);
    row.insertCell().append(action);
    for (const value of [...angles.map((angle) => format(angle / RAD)), ...position.map(format), format(error), state]) row.insertCell().textContent = value;
    if (this.historyRows.rows.length > history.capacity) this.historyRows.deleteRow(-1);
  }
}
