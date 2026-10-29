import { expect, type Page } from '@playwright/test';

// Existing word/chord timing regressions deliberately exercise the compatible
// chord-event mode; new text-block tests exercise the new-project default.
export async function useChordEvents(page: Page) {
  await expect(page.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
  const format = page.getByLabel('Subtitle format', { exact: true });
  if ((await format.inputValue()) !== 'chords') await format.selectOption('chords');
}
