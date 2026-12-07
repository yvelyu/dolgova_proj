import { calculationMarkup } from '../ui/calculation.js';
import { RAD } from '../robot/model.js';

export function exportCalculationJSON({ model, solver, target, rows }) {
  return JSON.stringify({
    version: 1,
    units: { length: 'mm', angle: 'rad', calculationTime: 'ms' },
    input: { robot: model.config, solver, target },
    live: { angles: model.angles, pose: model.pose },
    iterations: rows.map(({ run, id, snapshot }) => ({ run, id, ...snapshot })),
  }, null, 2);
}

function settingsMarkup({ config, parameters, target }) {
  const rounded = (values) => values.map((value) => Number(value.toPrecision(8))).join(' / ');
  return '<p>Высота основания, мм: ' + config.baseHeight + '. Длины звеньев, мм: ' + rounded(config.lengths)
    + '. Цель X / Y / Z, мм: ' + rounded(target) + '.</p><p>Начальные углы, °: ' + rounded(config.initial.map((angle) => angle / RAD))
    + '. Пределы J1–J4, °: ' + config.limits.map((pair) => '[' + rounded(pair.map((angle) => angle / RAD)) + ']').join(' ')
    + '.</p><p>Допуск, мм: ' + parameters.tolerance + '. Демпфирование λ: ' + parameters.damping + '. Коэффициент α: '
    + parameters.alpha + '. Максимальный шаг, °: ' + parameters.maxDelta / RAD + '. Лимит: ' + parameters.maxIterations + '.</p>';
}

const states = { running: 'выполняется', converged: 'цель достигнута', unreachable: 'цель вне геометрических границ',
  limit: 'лимит итераций', stalled: 'поиск без прогресса', numeric: 'численная ошибка' };

export function exportCalculationReport(rows) {
  let previousRun;
  const entries = rows.map(({ snapshot, run, iteration }) => {
    const header = previousRun === run ? '' : '<h2>Расчёт ' + run + '</h2>' + settingsMarkup(snapshot);
    previousRun = run;
    return header + '<article><h2>Шаг ' + iteration + ' · ' + states[snapshot.status] + '</h2><p>Время шага, мс: '
      + snapshot.stepMs.toFixed(3) + '. Накопленное время вычисления, мс: ' + snapshot.calculationMs.toFixed(3) + '.</p>'
      + calculationMarkup(snapshot, 'mathml') + '</article>';
  }).join('');
  return '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Расчёты кинематики R4</title>'
    + '<style>body{font:15px system-ui,sans-serif;max-width:1000px;margin:2em auto;padding:0 12px;color:#172131}'
    + 'article{border-top:2px solid #7890ae;margin-top:1.75em}.calc-stage{break-inside:avoid;border-bottom:1px solid #ccd4df}'
    + '.calc-formula,.calc-numeric{padding:.35em;overflow:auto}.calc-numeric{display:flex;flex-wrap:wrap;gap:12px}'
    + 'math{font-size:1.1em}@media print{body{margin:0}.calc-formula,.calc-numeric{overflow:visible}}</style>'
    + '<h1>Математический отчёт симулятора R4</h1><p>Сохранённых шагов: ' + rows.length + '.</p>' + entries + '</html>';
}
