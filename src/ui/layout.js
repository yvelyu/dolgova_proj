const panels = {
  scene: { css: '--left-width', panel: 'scene-panel', min: 142, limit: 430, sign: 1 },
  inspector: { css: '--right-width', panel: 'inspector-panel', min: 228, limit: 530, sign: -1 },
  timeline: { css: '--bottom-height', panel: 'timeline-panel', min: 142, limit: 430, sign: -1 },
};

export function bindLayout() {
  const app = document.getElementById('app');
  const workbench = document.getElementById('workbench');
  for (const [name, config] of Object.entries(panels)) {
    const buttons = [...app.querySelectorAll('[data-panel="' + name + '"]')];
    buttons.forEach((button) => button.addEventListener('click', () => {
      const collapsed = workbench.classList.toggle('hide-' + name);
      for (const control of buttons) {
        control.setAttribute('aria-expanded', String(!collapsed));
        if (control.classList.contains('collapsed-toggle')) {
          control.hidden = !collapsed;
          if (collapsed) control.focus();
        } else if (!collapsed) control.focus();
      }
    }));

    const splitter = document.getElementById('resize-' + name);
    const panel = document.getElementById(config.panel);
    const vertical = name === 'timeline';
    const measure = () => vertical ? panel.offsetHeight : panel.offsetWidth;
    const position = (event) => vertical ? event.clientY : event.clientX;
    const limit = () => {
      if (vertical) return Math.max(config.min, Math.min(config.limit, workbench.clientHeight - 278));
      const side = document.getElementById(name === 'scene' ? 'inspector-panel' : 'scene-panel');
      return Math.max(config.min, Math.min(config.limit, workbench.clientWidth - side.offsetWidth - 296));
    };
    const resize = (size) => {
      const value = Math.max(config.min, Math.min(limit(), size));
      workbench.style.setProperty(config.css, value + 'px');
      splitter.setAttribute('aria-valuenow', String(value));
    };
    let active;
    splitter.setAttribute('aria-valuemin', config.min);
    splitter.setAttribute('aria-valuemax', config.limit);
    splitter.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      active = { coordinate: position(event), size: measure() };
      splitter.setPointerCapture(event.pointerId);
      splitter.classList.add('active');
      app.classList.add('resizing');
    });
    splitter.addEventListener('pointermove', (event) => {
      if (active) resize(active.size + config.sign * (position(event) - active.coordinate));
    });
    splitter.addEventListener('lostpointercapture', () => {
      active = null;
      splitter.classList.remove('active');
      app.classList.remove('resizing');
    });
    splitter.addEventListener('keydown', (event) => {
      const directions = vertical ? { ArrowDown: 1, ArrowUp: -1 } : { ArrowRight: 1, ArrowLeft: -1 };
      const delta = directions[event.key];
      if (!delta) return;
      event.preventDefault();
      resize(measure() + delta * config.sign * 12);
    });
  }
}
