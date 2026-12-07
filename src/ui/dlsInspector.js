import katex from 'katex';
import 'katex/dist/katex.min.css';
import { RAD } from '../robot/model.js';
import { calculationMarkup } from './calculation.js';
import { HistoryPreview } from '../scene/historyPreview.js';

const formulas = [
  '\\mathbf e = P_{\\text{target}}-P(q)',
  'J=\\frac{\\partial P}{\\partial q}',
  '\\Delta q=J^\\mathsf{T}(JJ^\\mathsf{T}+\\lambda^2 I)^{-1}\\mathbf e',
  'q_{\\text{next}}=q+\\alpha\\,\\Delta q',
];
const decimals = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 5, useGrouping: false });

function valueText(value) {
  if (!Number.isFinite(value)) return '—';
  const magnitude = Math.abs(value);
  return magnitude >= 1e6 || (magnitude > 0 && magnitude < 1e-4) ? value.toExponential(3) : decimals.format(value);
}

function vectorText(values, divisor = 1) {
  return values?.map((value) => valueText(value / divisor)).join(' / ') ?? '—';
}

export class DLSInspector {
  constructor(restore) {
    this.dialog = document.getElementById('dls-dialog');
    this.note = document.getElementById('dls-note');
    this.values = document.getElementById('dls-values');
    this.jacobian = document.getElementById('dls-jacobian');
    this.data = document.getElementById('dls-data');
    this.detail = document.getElementById('dls-calculations');
    this.archive = document.getElementById('history-inspection');
    this.preview = new HistoryPreview(document.getElementById('history-preview'));
    this.overviewTab = document.getElementById('tab-dls-overview');
    this.detailTab = document.getElementById('tab-dls-calculations');
    this.detailTab.addEventListener('click', () => this.renderDetail(this.selected?.snapshot ?? this.snapshot));
    document.getElementById('restore-iteration').addEventListener('click', () => {
      if (!this.selected) return;
      this.dialog.close();
      restore(this.selected);
    });
    const container = document.getElementById('dls-formulas');
    for (const formula of formulas) {
      const element = document.createElement('div');
      katex.render(formula, element, { throwOnError: false });
      container.append(element);
    }
  }

  open(row, detailed = false) {
    this.selected = row;
    const selected = row?.snapshot ?? this.snapshot;
    this.archive.hidden = !row;
    if (row) document.getElementById('history-inspection-caption').textContent =
      'Архивная поза · расчёт ' + row.run + ', шаг ' + row.iteration;
    this.render(selected);
    if (!this.dialog.open) this.dialog.showModal();
    (detailed ? this.detailTab : this.overviewTab).click();
    if (row) this.preview.show(selected);
  }

  update(snapshot) {
    this.snapshot = snapshot;
    if (this.dialog.open && !this.selected) {
      this.render(snapshot);
      if (!this.detail.hidden) this.renderDetail(snapshot);
    }
  }

  renderDetail(snapshot) {
    if (this.rendered === snapshot && this.detail.childElementCount) return;
    this.rendered = snapshot;
    this.detail.innerHTML = snapshot ? calculationMarkup(snapshot) : '<p class="empty-note">Запустите расчёт, чтобы открыть подробные шаги.</p>';
  }

  render(snapshot) {
    this.values.hidden = !snapshot;
    if (!snapshot) {
      this.note.textContent = 'Запустите расчёт, чтобы увидеть значения этой итерации.';
      return;
    }
    const { diagnostics, iteration, phase } = snapshot;
    const kind = iteration === 0 ? 'начальная конфигурация'
      : phase === 'search' ? 'переход к новой конфигурации' : 'шаг DLS';
    this.note.textContent = 'Итерация ' + iteration + ' · ' + kind;
    this.jacobian.replaceChildren(...diagnostics.jacobian.flat().map((value) => {
      const cell = document.createElement('span');
      cell.textContent = valueText(value);
      return cell;
    }));
    this.data.replaceChildren(...[
      ['Ошибка e, мм', vectorText(diagnostics.errorVector)],
      ['Углы до шага, °', vectorText(diagnostics.angles, RAD)],
      ['Принятое изменение углов, °', vectorText(diagnostics.increment, RAD)],
      ['Норма ошибки после шага, мм', valueText(snapshot.error)],
      ['Коэффициент α', valueText(diagnostics.alpha)],
      ['λ принятой попытки', valueText(diagnostics.damping)],
      ['Множитель сокращения шага', valueText(diagnostics.factor)],
    ].flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      return [term, description];
    }));
  }
}
