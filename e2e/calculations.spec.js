import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('production exposes archived calculations, explicit restore and offline exports', async ({ page }) => {
  await page.goto('./');
  await page.getByText('Пошагово', { exact: true }).click();
  await page.locator('#solve').click();
  await page.locator('#step').click();
  await expect(page.locator('#step')).toBeEnabled();
  await expect(page.locator('#iteration-value')).toHaveText('1');
  await page.locator('#convergence-log').click();
  await expect(page.locator('#convergence-log')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#convergence-plot').hover();
  await expect(page.locator('#convergence-tip')).toContainText('Шаг');
  await page.locator('#show-telemetry').click();
  await expect(page.locator('#metric-error-vector')).not.toHaveText('—');
  await expect(page.locator('#metric-calculation')).not.toHaveText('—');
  await page.getByRole('button', { name: 'Закрыть данные' }).click();
  await page.locator('#tab-iterations').click();
  await page.getByRole('button', { name: 'Открыть расчёт 1, шаг 0', exact: true }).click();
  await expect(page.locator('#history-preview canvas')).toBeVisible();
  await expect(page.locator('#dls-calculations .calc-stage')).toHaveCount(14);
  await expect(page.locator('#iteration-value')).toHaveText('1');
  await page.locator('#restore-iteration').click();
  await expect(page.locator('#iteration-value')).toHaveText('0');
  await expect(page.locator('#step')).toBeEnabled();
  await page.locator('#step').click();
  await expect(page.locator('#iteration-value')).toHaveText('1');
  for (const [control, extension] of [['history-export', '.csv'], ['results-export', '.json'], ['report-export', '.html']]) {
    const downloadEvent = page.waitForEvent('download');
    await page.locator('#' + control).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toMatch(new RegExp('\\' + extension + '$'));
    const content = await readFile(await download.path(), 'utf8');
    if (extension === '.json') {
      const { iterations, units } = JSON.parse(content);
      expect(units.angle).toBe('rad');
      expect(iterations.find((entry) => entry.iteration === 1).diagnostics.direction.scaledMatrix).toHaveLength(3);
    }
    if (extension === '.html') expect(content).toContain('Критерий сходимости');
  }
});
