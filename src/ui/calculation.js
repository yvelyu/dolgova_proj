import katex from 'katex';
import { RAD } from '../robot/model.js';

const num = (value) => {
  if (!Number.isFinite(value)) return '\\text{—}';
  const [base, exponent] = Number(value.toPrecision(6)).toString().split('e');
  return exponent ? base + '\\times 10^{' + Number(exponent) + '}' : base;
};
const matrix = (rows) => '\\begin{bmatrix}' + rows.map((row) => row.map(num).join('&')).join('\\\\') + '\\end{bmatrix}';
const vector = (items) => matrix(items.map((item) => [item]));
const degree = (items) => vector(items.map((value) => value / RAD)) + '{}^{\\circ}';
const rows4 = (cells) => [0, 4, 8, 12].map((i) => cells.slice(i, i + 4));
const transposed = (j) => j[0].map((_, i) => j.map((row) => row[i]));
const missing = '\\text{—}';
const value = (items, convert = vector) => items ? convert(items) : missing;

export function calculationSections(snapshot) {
  const { diagnostics: d, target, residual, pose, angles, parameters: p, iteration } = snapshot;
  const system = d.direction;
  const used = Boolean(d.increment);
  const check = residual.norm === null ? '\\text{—}' : residual.norm <= p.tolerance ? '\\leq' : '>';
  const q = value(d.angles, degree);
  return [
    ['Исходные углы', 'q_k=[q_1,q_2,q_3,q_4]^\\mathsf{T}', 'q_k=' + q,
      'Вычисления выполнены в радианах. Углы в отчёте приведены в градусах.'],
    ['Преобразования звеньев',
      'T_1=\\operatorname{Trans}_z(h)R_z(q_1),\\quad T_2=R_{-y}(q_2),\\quad T_3=\\operatorname{Trans}_x(l_1)R_{-y}(q_3),\\quad T_4=\\operatorname{Trans}_x(l_2)R_{-y}(q_4),\\quad T_5=\\operatorname{Trans}_x(l_3)',
      d.before.local.map((m, i) => 'T_{' + (i + 1) + '}=' + matrix(rows4(m))),
      'Это локальные однородные преобразования цепи до текущей итерации.'],
    ['Итоговая матрица прямой кинематики', 'T_{0,\\mathrm{TCP}}=T_1T_2T_3T_4T_5',
      'T_{0,\\mathrm{TCP}}=' + matrix(rows4(d.before.toolMatrix)),
      'Первые три столбца задают ориентацию. Последний столбец содержит мировое положение TCP.'],
    ['Координаты TCP до шага', 'P(q_k)=(T_{14},T_{24},T_{34})^\\mathsf{T}',
      'P(q_k)=' + vector(d.before.position) + '\\,\\mathrm{mm}', 'Координаты взяты из матрицы прямой кинематики.'],
    ['Целевые координаты', 'P_\\star=(X_\\star,Y_\\star,Z_\\star)^\\mathsf{T}',
      'P_\\star=' + vector(target) + '\\,\\mathrm{mm}', 'Это цель, сохранённая вместе с итерацией.'],
    ['Вектор ошибки до шага', 'e_k=P_\\star-P(q_k)',
      'e_k=' + vector(target) + '-' + vector(d.before.position) + '=' + vector(d.errorVector) + '\\,\\mathrm{mm}',
      'Знак каждой компоненты показывает направление поправки в мировых осях.'],
    ['Матрица Якоби 3×4', 'J_i=a_i\\times (P(q_k)-p_i)',
      'J=' + matrix(d.jacobian), 'Столбцы соответствуют J1–J4. Строки X, Y, Z измеряются в миллиметрах на радиан.'],
    ['Транспонированный якобиан', '(J^\\mathsf{T})_{ij}=J_{ji}',
      'J^\\mathsf{T}=' + matrix(transposed(d.jacobian)),
      'Транспонирование даёт матрицу 4×3, переводящую пространственное решение в поправки четырёх суставов.'],
    ['Демпфированная система', 'A=J_fJ_f^\\mathsf{T}+\\lambda_{\\mathrm{eff}}^2I,\\quad A_s=A/s^2',
      system ? ['J_f=' + matrix(system.effectiveJacobian),
        '\\lambda_{\\mathrm{eff}}=' + num(system.effectiveDamping) + ',\\quad s=' + num(system.scale),
        'A=' + matrix(system.matrix) + ',\\quad A_s=' + matrix(system.scaledMatrix)] : missing,
      system ? 'Jf содержит нули в столбцах суставов, заблокированных ограничениями. Решатель использует масштабированную матрицу As.'
        : 'На этом этапе демпфированная система не решалась.'],
    ['Изменение углов', '\\Delta q_{\\mathrm{DLS}}=J_f^\\mathsf{T}A^{-1}e_k',
      system ? ['\\Delta q_{\\mathrm{DLS}}=' + degree(system.primary),
        '\\Delta q_{\\mathrm{prior}}=' + value(system.secondary, degree) + ',\\quad \\alpha=' + num(d.alpha) + ',\\quad \\beta=' + num(d.factor),
        '\\Delta q_{\\mathrm{applied}}=' + value(d.increment, degree)]
        : d.restart ? ['\\operatorname{cap}(q_{\\mathrm{seed}}-q_k)=' + degree(d.restart.capped),
          '\\Delta q_{\\mathrm{applied}}=' + value(d.increment, degree)] : missing,
      d.restart ? 'Шаг относится к поиску новой стартовой конфигурации. Изменение ограничено максимальным шагом.'
        : iteration === 0 ? 'Это исходная конфигурация перед первым шагом.'
          : used ? 'К шагу DLS добавляется поправка к исходной позе, если решатель её использовал. Затем применяются α, лимит шага, β и ограничения.'
            : 'Пробный шаг не принят. Суставы остались в исходной конфигурации.'],
    ['Новые углы с ограничениями', 'q_{k+1}=\\operatorname{limits}(q_{\\mathrm{trial}})',
      ['q_{\\mathrm{trial}}=' + value(d.proposed, degree), 'q_{k+1}=' + degree(angles)],
      'Численный результат учитывает пределы суставов. Для периодического J1 сохраняется непрерывное представление угла.'],
    ['Координаты TCP после шага', 'P(q_{k+1})=\\operatorname{pos}(T_{0,\\mathrm{TCP}}(q_{k+1}))',
      'P(q_{k+1})=' + vector(pose.position) + '\\,\\mathrm{mm}', 'Координаты снова вычислены прямой кинематикой.'],
    ['Остаточная ошибка', 'e_{k+1}=P_\\star-P(q_{k+1}),\\quad r=\\|e_{k+1}\\|_2',
      'e_{k+1}=' + vector(residual.vector) + '\\,\\mathrm{mm},\\quad r=' + num(residual.norm) + '\\,\\mathrm{mm}',
      'Это ошибка математической позы. Фактический TCP может ещё двигаться к ней.'],
    ['Критерий сходимости', 'r\\leq\\varepsilon',
      'r=' + num(residual.norm) + '\\,\\mathrm{mm}\\quad ' + check + '\\quad\\varepsilon=' + num(p.tolerance) + '\\,\\mathrm{mm}',
      'Сравнивается полная евклидова норма с заданным допуском. Статус также учитывает геометрию, точность и лимит итераций.'],
  ];
}

export function calculationMarkup(snapshot, output = 'htmlAndMathml') {
  const math = (formula) => katex.renderToString(formula, { output, throwOnError: false });
  return calculationSections(snapshot).map(([title, formula, data, explanation], i) =>
    '<section class="calc-stage"><h3>' + (i + 1) + '. ' + title + '</h3><div class="calc-formula">'
    + math(formula) + '</div><div class="calc-numeric">' + [data].flat().map((entry) => '<div>' + math(entry) + '</div>').join('')
    + '</div><p>' + explanation + '</p></section>').join('');
}
