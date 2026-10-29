import { useChordEvents } from './legacy-subtitles';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';

test('editor panels and native dialogs have accessible names, focus and desktop/mobile layout', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
  const audit = async () => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) })),
    ).toEqual([]);
  };
  await audit();
  const help = page.getByRole('button', { name: 'Help', exact: true });
  await help.click();
  const dialog = page.getByRole('dialog', { name: 'Using Chordcut' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close dialog' })).toBeFocused();
  await audit();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(help).toBeFocused();
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await useChordEvents(page);
  await page
    .getByLabel('Lyrics with chords')
    .fill('[Am]Cahaya pagi [G]bersamamu\n[C]Sing a little [F]song');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await audit();
  await page.getByRole('tab', { name: 'Lyrics & chords', exact: true }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Style', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Style', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await audit();
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await audit();
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByText('Checking local codec support…')).toHaveCount(0);
  await audit();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await audit();
});
