import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

test('reviewed import retains metadata, unknown tokens and unchanged manual cues', async ({
  page,
}, info) => {
  await page.goto('/');
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page
    .getByLabel('Lyrics with chords')
    .fill(
      '{title: Pulang}\n{key: C}\n{capo: 2}\nC       Am\nHello my friend\n[WeirdChord]🎸 Last line',
    );
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Review lyric import', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.cue-card')).toHaveCount(0);
  await expect(page.locator('.import-preview')).toContainText('[WeirdChord]🎸 Last line');
  await page.getByRole('button', { name: 'Use these lyrics', exact: true }).click();
  await page.locator('.cue-card summary').first().click();
  await page.getByLabel('Line 1 start', { exact: true }).fill('.4');
  await page.getByLabel('Line 1 start', { exact: true }).press('Tab');
  const save = async (name: string) => {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const file = info.outputPath(name);
    await (await event).saveAs(file);
    return JSON.parse(await readFile(file, 'utf8'));
  };
  const before = await save('before.json');
  await page
    .getByLabel('Lyrics with chords')
    .fill(
      '{title: Pulang}\n{key: C}\n{capo: 2}\n[F]New intro\n[C]Hello my[Am] friend\n[WeirdChord]🎸 Last line',
    );
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Use these lyrics', exact: true }).click();
  const after = await save('after.json');
  expect(after.song).toEqual({ title: 'Pulang', key: 'C', capo: 2, show: true });
  expect(after.cues[1]).toEqual(before.cues[0]);
  expect(after.cues[2]).toEqual(before.cues[1]);
  await page.getByRole('tab', { name: 'Style', exact: true }).click();
  await expect(page.getByLabel('Song title', { exact: true })).toHaveValue('Pulang');
});

test('long cue overflow is visible and bundled fonts are cached for offline worker export', async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  await page.goto('/');
  await page
    .getByTestId('video-input')
    .setInputFiles(path.resolve('tests/fixtures/source-rotated.mp4'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill('[C]' + 'kata '.repeat(600));
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Split it into shorter cues' }),
  ).toBeVisible();
  const count = await page.evaluate(async () => {
    const cache = await caches.open('chordcut-fonts-v1');
    return (await cache.keys()).length;
  });
  expect(count).toBe(2);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  expect(await (await event).failure()).toBeNull();
});
