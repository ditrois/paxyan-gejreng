import { expect, type Page } from '@playwright/test';

// These regression scenarios deliberately edit/export the source without an
// opening card. Default inclusion is exercised in intro.spec.ts.
export async function useSourceOnly(page: Page) {
  await expect(page.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('tab', { name: 'Style', exact: true }).click();
  await page.getByLabel('Add 3-second intro', { exact: true }).uncheck();
  await page.getByRole('tab', { name: 'Lyrics & chords', exact: true }).click();
}
