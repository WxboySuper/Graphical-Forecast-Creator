import { test, expect } from '@playwright/test';
import { prepareAppState } from './testSetup';

const LAYOUTS = ['sidebar', 'bottom'] as const;
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

test.describe('Winter window time fields', () => {
  for (const layout of LAYOUTS) {
    for (const viewport of VIEWPORTS) {
      test(`${layout} fields show full date and time at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await prepareAppState(page);
        await page.goto(`/forecast/winter?localBetaBypass=true&winterLayout=${layout}`);

        if (layout === 'sidebar') {
          await page.getByRole('button', { name: 'Forecast', exact: true }).click();
          await page.getByRole('button', { name: 'New window' }).click();
        } else {
          await page.getByRole('tab', { name: 'Windows' }).click();
          await page.getByRole('button', { name: 'New window' }).click();
        }

        const starts = page.getByRole('textbox', { name: 'Starts' });
        const ends = page.getByRole('textbox', { name: 'Ends' });
        await expect(starts).toBeVisible();
        await starts.fill('Fri Dec 18, 9:00 AM');
        await ends.fill('Sat Dec 19, 11:30 PM');
        await expectTimeFieldsToFit([starts, ends]);

        await page.getByRole('button', { name: 'Create window' }).click();
        await page.getByRole('button', { name: 'Edit window Window 1' }).click();
        const editForm = page.getByRole('form', { name: 'Edit time window' });
        await expectTimeFieldsToFit([
          editForm.getByRole('textbox', { name: 'Starts' }),
          editForm.getByRole('textbox', { name: 'Ends' }),
        ]);
      });
    }
  }
});

async function expectTimeFieldsToFit(fields: Array<import('@playwright/test').Locator>): Promise<void> {
  for (const field of fields) {
    const fits = await field.evaluate((input) => {
      const style = getComputedStyle(input);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) return false;
      context.font = style.font;
      const textWidth = context.measureText((input as HTMLInputElement).value).width;
      const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      return input.clientWidth - horizontalPadding >= textWidth;
    });
    expect(fits, 'time field should show its full value').toBe(true);
  }
}
