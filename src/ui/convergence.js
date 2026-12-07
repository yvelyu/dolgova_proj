export class ConvergencePlot {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tooltip = document.getElementById('convergence-tip');
    const log = document.getElementById('convergence-log');
    log.addEventListener('click', () => {
      this.logarithmic = !this.logarithmic;
      log.setAttribute('aria-pressed', String(this.logarithmic));
      this.draw();
    });
    canvas.addEventListener('pointermove', ({ clientX, clientY }) => this.showTip(clientX, clientY));
    canvas.addEventListener('pointerleave', () => { this.tooltip.hidden = true; });
    this.update([]);
    new ResizeObserver(() => this.draw()).observe(canvas);
    document.fonts.ready.then(() => this.draw());
  }

  update(errors) {
    this.errors = errors;
    this.tooltip.hidden = true;
    this.draw();
  }

  showTip(clientX, clientY) {
    if (!this.bounds || !this.errors.length) return;
    const box = this.canvas.getBoundingClientRect();
    const { left, right } = this.bounds;
    const fraction = Math.min(1, Math.max(0, (clientX - box.left - left) / (right - left)));
    const index = Math.round(fraction * (this.errors.length - 1));
    const value = this.errors[index];
    this.tooltip.textContent = 'Шаг ' + index + ' · ' + (Number.isFinite(value) ?
      new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 5 }).format(value) + ' мм' : 'ошибка недоступна');
    this.tooltip.hidden = false;
    const panel = this.canvas.parentElement.getBoundingClientRect();
    this.tooltip.style.left = Math.max(4, Math.min(clientX - panel.left + 8, panel.width - this.tooltip.offsetWidth - 4)) + 'px';
    this.tooltip.style.top = Math.max(8, clientY - panel.top - 29) + 'px';
  }

  draw() {
    const { canvas, ctx, errors } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!ctx || width < 50 || height < 30) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    const left = 37, right = width - 9, top = 7, bottom = height - 19;
    this.bounds = { left, right };
    const valid = (value) => Number.isFinite(value) && (!this.logarithmic || value > 0);
    const finite = errors.filter(valid);
    const peak = finite.length ? Math.max(...finite) : 1;
    const scale = peak > 0 ? 10 ** Math.floor(Math.log10(peak)) : 1;
    const expanded = Math.ceil(peak / scale) * scale;
    let maximum = Number.isFinite(expanded) && expanded > 0 ? expanded : Math.max(peak, 1);
    let minimum = 0;
    if (this.logarithmic) {
      minimum = finite.length ? Math.floor(Math.log10(Math.min(...finite))) : -1;
      maximum = Math.max(minimum + 1, Math.ceil(Math.log10(peak)));
    }
    const last = Math.max(1, errors.length - 1);
    const x = (n) => left + n * (right - left) / last;
    const y = (v) => bottom - (v - minimum) / (maximum - minimum) * (bottom - top);
    const tickText = (value) => value === 0 ? '0' : Math.abs(value) >= 1e4 || Math.abs(value) < 0.01
      ? value.toExponential(0) : new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 3 }).format(value);

    ctx.font = '9px "JetBrains Mono Variable", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9aa5b5';
    ctx.strokeStyle = '#363c46';
    for (let i = 0; i <= 3; i++) {
      const value = minimum + (maximum - minimum) * (i / 3), row = y(value);
      ctx.beginPath();
      ctx.moveTo(left, row);
      ctx.lineTo(right, row);
      ctx.stroke();
      ctx.fillText(tickText(this.logarithmic ? 10 ** value : value), left - 6, row);
    }
    ctx.textAlign = 'center';
    const steps = last > 3 ? [0, Math.round(last / 2), last] : [0, last];
    steps.forEach((step) => ctx.fillText(String(step), x(step), bottom + 12));
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#424b58';
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, bottom);
    ctx.stroke();
    if (!finite.length) return;

    ctx.strokeStyle = '#5895e8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    let linked = false, tip;
    errors.forEach((value, i) => {
      if (!valid(value)) {
        linked = false;
        return;
      }
      tip = [x(i), y(this.logarithmic ? Math.log10(value) : value)];
      if (linked) ctx.lineTo(...tip);
      else ctx.moveTo(...tip);
      linked = true;
    });
    ctx.stroke();
    ctx.fillStyle = '#85b3f0';
    ctx.beginPath();
    ctx.arc(...tip, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}
