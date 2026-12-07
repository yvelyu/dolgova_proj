import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const coords = (page, axis) => page.getByLabel('Координата ' + axis);
const byId = (page, id) => page.locator('#' + id);
const number = (text) => Number(text.trim().replace('−', '-').replace(',', '.'));

async function setTarget(page, point) {
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) await coords(page, axis).fill(String(point[i]));
}

async function expectTCP(page, goal, tolerance = 0.1) {
  const tcp = page.locator('#tcp-value span');
  await expect(tcp).toHaveCount(3);
  const values = (await tcp.allTextContents()).map((value) => number(value.slice(1)));
  expect(Math.hypot(...values.map((value, i) => value - goal[i]))).toBeLessThanOrEqual(tolerance);
}

async function openSettings(page, tab = 'config') {
  await byId(page, 'open-settings').click();
  await byId(page, 'tab-' + tab).click();
}

async function closeSettings(page) {
  const close = page.getByRole('button', { name: 'Закрыть настройки' });
  if (await close.isVisible()) await close.click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#viewport canvas')).toBeVisible();
});

test('the production build loads at a proxy prefix and animates the TCP to the demonstration target', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await expect(page).toHaveURL(/\/robot\/$/);
  await expect(page.locator('#viewport canvas')).toBeVisible();
  await expect(page.locator('#webgl-message')).toBeHidden();
  await expect(page.locator('.tcp-label')).toBeVisible();
  await expect(page.locator('.target-label')).toBeVisible();
  const goal = (await Promise.all(['X', 'Y', 'Z'].map((axis) => coords(page, axis).inputValue()))).map(number);
  await byId(page, 'solve').click();
  await expect(page.locator('#status-title')).toHaveText('Цель достигнута', { timeout: 15000 });
  await expectTCP(page, goal);
  expect(number(await page.locator('#error-value').innerText())).toBeLessThanOrEqual(0.1);
  expect(errors).toEqual([]);
});

test('manual mode records one step and shows the live 3×4 Jacobian with KaTeX formulas', async ({ page }) => {
  await page.getByText('Пошагово', { exact: true }).click();
  await byId(page, 'solve').click();
  await expect(page.locator('#iteration-value')).toHaveText('0');
  const next = byId(page, 'step');
  await next.click();
  await expect(next).toBeEnabled();
  await expect(page.locator('#iteration-value')).toHaveText('1');
  await byId(page, 'show-dls').click();
  await expect(page.getByRole('dialog', { name: 'Обратная кинематика · DLS' })).toBeVisible();
  await expect(page.locator('#dls-formulas .katex')).toHaveCount(4);
  await expect(page.locator('#dls-jacobian span')).toHaveCount(12);
  await expect(page.locator('#dls-note')).toContainText('Итерация 1');
  await expect(page.locator('#dls-data')).toContainText('Принятое изменение углов');
});

test('right drag changes height only and a two-point route stops at its last target', async ({ page }) => {
  await byId(page, 'clear-route').click();
  const initial = await Promise.all(['X', 'Y', 'Z'].map((axis) => coords(page, axis).inputValue()));
  const view = await page.locator('#viewport canvas').boundingBox();
  const x = view.x + view.width * 0.22, y = view.y + view.height * 0.65;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x, y - 34, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await expect(coords(page, 'X')).toHaveValue(initial[0]);
  await expect(coords(page, 'Y')).toHaveValue(initial[1]);
  expect(number(await coords(page, 'Z').inputValue())).toBeGreaterThan(number(initial[2]));
  for (const point of [[405, 130, 255], [365, 180, 270]]) {
    await setTarget(page, point);
    await byId(page, 'add-point').click();
  }
  await byId(page, 'run-route').click();
  await expect(page.locator('#status-title')).toHaveText('Маршрут завершён', { timeout: 15000 });
  await expectTCP(page, [365, 180, 270]);
});

test('JSON import restores the project and rejects malformed files without changing it', async ({ page }) => {
  await byId(page, 'clear-route').click();
  await setTarget(page, [385, 145, 260]);
  await byId(page, 'add-point').click();
  await page.getByText('Пошагово', { exact: true }).click();
  await openSettings(page);
  await page.getByLabel('Высота основания').fill('140');
  await page.getByLabel('Длина плеча').fill('275');
  await page.getByRole('button', { name: 'Применить параметры' }).click();
  await expect(byId(page, 'settings-dialog')).toBeVisible();
  await byId(page, 'tab-joints').click();
  const firstJoint = page.getByLabel('Угол J1');
  await expect(firstJoint).toHaveValue('17');
  await firstJoint.fill('45');
  await expect(page.locator('#orientation-value')).toContainText('45,00°');
  await byId(page, 'tab-project').click();

  const saving = page.waitForEvent('download');
  await byId(page, 'save-project').click();
  const file = await (await saving).path();
  const result = JSON.parse(await readFile(file, 'utf8'));
  expect(result).toMatchObject({ version: 1, mode: 'step', target: [385, 145, 260], waypoints: [[385, 145, 260]],
    robot: { baseHeight: 140, lengths: [275, 200, 100] } });

  await page.reload();
  await page.locator('#project-file').setInputFiles(file);
  await expect(page.locator('#project-message')).toHaveText('Проект открыт.');
  await expect(coords(page, 'X')).toHaveValue('385');
  await expect(page.getByRole('radio', { name: 'Пошагово' })).toBeChecked();
  await expect(page.locator('#route-count')).toHaveText('1');
  await expect(page.locator('#orientation-value')).toContainText('45,00°');
  await page.locator('#project-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.locator('#project-message')).toContainText('корректный JSON');
  await expect(coords(page, 'X')).toHaveValue('385');
  await expect(page.locator('#route-count')).toHaveText('1');
});

test('geometric exclusion, iteration limit and numerical failure are shown separately', async ({ page }) => {
  await setTarget(page, [980, 0, 100]);
  await byId(page, 'solve').click();
  await expect(page.locator('#status-title')).toHaveText('Цель вне геометрических границ');
  await expect(page.locator('#iteration-value')).toHaveText('0');
  await openSettings(page);
  await page.getByLabel('Макс. итераций').fill('1');
  await page.getByRole('button', { name: 'Применить параметры' }).click();
  await closeSettings(page);
  await setTarget(page, [430, 190, 285]);
  await byId(page, 'solve').click();
  await expect(page.locator('#status-title')).toHaveText('Лимит итераций');
  await openSettings(page);
  await page.getByLabel('Допуск, мм').fill('1e-18');
  await page.getByRole('button', { name: 'Применить параметры' }).click();
  await closeSettings(page);
  await byId(page, 'solve').click();
  await expect(page.locator('#status-title')).toHaveText('Численная ошибка');
  await expect(page.locator('#status-detail')).toContainText('Достижимость не определена');
});
