import { expect, test } from '@playwright/test';

const byId = (page, id) => page.locator('#' + id);
const coordinate = (page, axis) => page.getByLabel('Координата ' + axis, { exact: true });

async function setTarget(page, point) {
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) await coordinate(page, axis).fill(String(point[i]));
}

function numbers(text) {
  return (text.match(/[−-]?\d+(?:[,.]\d+)?/g) ?? []).map((value) => Number(value.replace('−', '-').replace(',', '.')));
}

async function tcpPosition(page) {
  return numbers((await page.locator('#tcp-value output').allTextContents()).join('\n'));
}

function separation(point, target) {
  if (point.length !== 3) return Infinity;
  return Math.hypot(...point.map((coordinate, i) => coordinate - target[i]));
}

async function drag(page, handle, dx, dy) {
  const bounds = await handle.boundingBox();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

const panelControl = (page, panel, expanded) =>
  page.locator('button[aria-controls="' + panel + '"][aria-expanded="' + expanded + '"]').filter({ visible: true }).first();

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#viewport canvas')).toBeVisible();
  await expect(byId(page, 'webgl-message')).toBeHidden();
});

test('production loads the interface and numeric fonts from the application origin', async ({ page }) => {
  const fontRequests = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fontRequests.push(new URL(request.url()));
  });
  await page.reload();
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family);
  });
  expect(loaded.some((family) => /Inter/i.test(family))).toBe(true);
  expect(loaded.some((family) => /JetBrains Mono/i.test(family))).toBe(true);
  const origin = new URL(page.url()).origin;
  expect(fontRequests.length).toBeGreaterThanOrEqual(2);
  expect(fontRequests.every((url) => url.origin === origin && url.pathname.startsWith('/robot/assets/'))).toBe(true);
});

test('workbench panels resize independently and reopen after collapsing', async ({ page }) => {
  const scene = byId(page, 'scene-panel');
  const inspector = byId(page, 'inspector-panel');
  const timeline = byId(page, 'timeline-panel');
  const viewport = byId(page, 'viewport');
  const originalScene = await scene.boundingBox();
  const originalInspector = await inspector.boundingBox();
  const originalTimeline = await timeline.boundingBox();
  const originalViewport = await viewport.boundingBox();

  await drag(page, byId(page, 'resize-scene'), 44, 0);
  await expect.poll(async () => (await scene.boundingBox()).width).toBeGreaterThan(originalScene.width + 20);
  await expect.poll(async () => (await viewport.boundingBox()).width).toBeLessThan(originalViewport.width - 20);

  await drag(page, byId(page, 'resize-inspector'), -36, 0);
  await expect.poll(async () => (await inspector.boundingBox()).width).toBeGreaterThan(originalInspector.width + 16);

  await drag(page, byId(page, 'resize-timeline'), 0, -42);
  await expect.poll(async () => (await timeline.boundingBox()).height).toBeGreaterThan(originalTimeline.height + 16);

  for (const panel of ['scene-panel', 'inspector-panel', 'timeline-panel']) {
    await panelControl(page, panel, true).click();
    await expect(panelControl(page, panel, false)).toBeVisible();
    await panelControl(page, panel, false).click();
    await expect(panelControl(page, panel, true)).toBeVisible();
  }
});

test('camera presets and orientation cube update the viewport and scene visibility is reversible', async ({ page }) => {
  const select = byId(page, 'camera-view');
  const canvas = page.locator('#viewport canvas');
  const initial = await canvas.screenshot();
  await page.locator('#orientation-cube [data-view="front"]').click();
  await expect(select).toHaveValue('front');
  await select.selectOption('top');
  await expect(select).toHaveValue('top');
  const top = await canvas.screenshot();
  expect(top.equals(initial)).toBe(false);

  await select.selectOption('side');
  await expect(select).toHaveValue('side');
  await select.selectOption('iso');
  await expect(select).toHaveValue('iso');

  const coordinates = await Promise.all(['X', 'Y', 'Z'].map((axis) => coordinate(page, axis).inputValue()));
  const beforePan = await canvas.screenshot();
  const bounds = await canvas.boundingBox();
  const x = bounds.x + bounds.width * 0.3;
  const y = bounds.y + bounds.height * 0.55;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x + 54, y + 32, { steps: 7 });
  await page.mouse.up({ button: 'middle' });
  expect((await canvas.screenshot()).equals(beforePan)).toBe(false);
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) await expect(coordinate(page, axis)).toHaveValue(coordinates[i]);
  await byId(page, 'reset-camera').click();

  const tcp = page.locator('.tcp-label');
  const toggle = page.locator('[data-visibility="tcp"]');
  await expect(tcp).toBeVisible();
  await toggle.click();
  await expect(tcp).toBeHidden();
  await toggle.click();
  await expect(tcp).toBeVisible();
});

test('fullscreen toolbar switches presentation mode in both directions', async ({ page }) => {
  const fullscreen = byId(page, 'fullscreen');
  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute('aria-pressed', 'true');
  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute('aria-pressed', 'false');
});

test('dragging a projected axis handle preserves the other two target coordinates', async ({ page }) => {
  const axes = ['X', 'Y', 'Z'];
  const canvas = page.locator('#viewport canvas');
  for (const [i, axis] of axes.entries()) {
    await setTarget(page, [270, 90, 245]);
    const handle = page.locator('#viewport [data-drag-axis="' + axis.toLowerCase() + '"]');
    await expect(handle).toBeVisible();
    const before = await Promise.all(axes.map((name) => coordinate(page, name).inputValue()));
    const bounds = await canvas.boundingBox();
    const [handlePoint, targetPoint] = await page.evaluate((name) => {
      const position = (element) => [parseFloat(element.style.left), parseFloat(element.style.top)];
      const handle = document.querySelector('[data-drag-axis="' + name + '"]');
      return [position(handle), position(document.querySelector('.target-label'))];
    }, axis.toLowerCase());
    const [dx, dy] = handlePoint.map((value, j) => value - targetPoint[j]);
    const scale = 23 / Math.hypot(dx, dy);
    const x = bounds.x + handlePoint[0];
    const y = bounds.y + handlePoint[1];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx * scale, y + dy * scale, { steps: 6 });
    await page.mouse.up();
    await expect(coordinate(page, axis)).not.toHaveValue(before[i]);
    for (const [j, unchanged] of axes.entries()) {
      if (j !== i) await expect(coordinate(page, unchanged)).toHaveValue(before[j]);
    }
  }
});

test('moving calculated and actual joints remain distinct and pause preserves the stopped pose', async ({ page }) => {
  test.setTimeout(45000);
  const actual = page.locator('#angles-actual output');
  const planned = page.locator('#angles-planned output');
  const pause = byId(page, 'pause');
  const speed = byId(page, 'playback-speed');
  const initial = await tcpPosition(page);
  const goal = [-210, 220, 330];

  await speed.selectOption('0.5');
  await setTarget(page, goal);
  await byId(page, 'solve').click();
  await expect(byId(page, 'iteration-value')).not.toHaveText('0');
  await expect.poll(async () => {
    const [setpoints, positions] = await Promise.all([planned.allTextContents(), actual.allTextContents()]);
    return numbers(setpoints.join('\n')).length === 4
      && numbers(positions.join('\n')).length === 4
      && positions.some((position, i) => position !== setpoints[i]);
  }).toBe(true);

  await pause.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  let stationary = null;
  let stableSamples = 0;
  await expect.poll(async () => {
    const current = (await actual.allTextContents()).join('\n');
    stableSamples = current === stationary ? stableSamples + 1 : 0;
    stationary = current;
    return stableSamples;
  }, { intervals: [120], timeout: 5000 }).toBeGreaterThanOrEqual(3);
  expect(separation(await tcpPosition(page), goal)).toBeGreaterThan(0.1);
  expect(separation(await tcpPosition(page), initial)).toBeLessThan(separation(goal, initial));

  await speed.selectOption('2');
  await pause.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await expect(byId(page, 'status-title')).toHaveText('Цель достигнута', { timeout: 20000 });
  await expect.poll(async () => separation(await tcpPosition(page), goal)).toBeLessThanOrEqual(0.1);
  await expect(byId(page, 'convergence-plot')).toBeVisible();
});

test('route playback records a timeline that can seek between real TCP poses', async ({ page }) => {
  test.setTimeout(45000);
  const speed = byId(page, 'playback-speed');
  const timeline = byId(page, 'timeline-slider');
  const goal = [365, 180, 270];
  const initial = await tcpPosition(page);
  await byId(page, 'clear-route').click();
  for (const point of [[405, 130, 255], goal]) {
    await setTarget(page, point);
    await byId(page, 'add-point').click();
  }
  await expect(byId(page, 'route-count')).toHaveText('2');
  await speed.selectOption('2');
  await expect(speed).toHaveValue('2');
  await byId(page, 'run-route').click();
  await expect(byId(page, 'status-title')).toHaveText('Маршрут завершён', { timeout: 20000 });
  await expect.poll(async () => separation(await tcpPosition(page), goal)).toBeLessThanOrEqual(0.1);
  await expect(timeline).toBeEnabled();

  await timeline.press('Home');
  await expect.poll(async () => separation(await tcpPosition(page), initial)).toBeLessThanOrEqual(0.2);
  await timeline.press('End');
  await expect.poll(async () => separation(await tcpPosition(page), goal)).toBeLessThanOrEqual(0.1);
});

test('captures reference comparison screenshots', async ({ page }, testInfo) => {
  test.skip(process.env.KINETICA_SCREENSHOTS !== '1', 'Set KINETICA_SCREENSHOTS=1 to retain desktop screenshots.');
  await page.setViewportSize({ width: 1536, height: 960 });
  await page.reload();
  await expect(page.locator('#viewport canvas')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: testInfo.outputPath('workbench-idle.png'), animations: 'disabled' });
  await byId(page, 'solve').click();
  await expect(byId(page, 'status-title')).toHaveText('Цель достигнута', { timeout: 20000 });
  await page.screenshot({ path: testInfo.outputPath('workbench-completed.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 791, height: 530 });
  await page.reload();
  await expect(page.locator('#viewport canvas')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const inspector = await byId(page, 'inspector-panel').boundingBox();
  const chart = await byId(page, 'convergence-plot').boundingBox();
  expect(chart.y + chart.height).toBeLessThanOrEqual(inspector.y + inspector.height + 1);
  await page.screenshot({ path: testInfo.outputPath('workbench-reference-size.png'), animations: 'disabled' });
});
