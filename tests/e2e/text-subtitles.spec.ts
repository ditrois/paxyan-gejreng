import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';

test('plain four-row text blocks stay together in editor, JSON, recovery and offline export', async ({
  page,
  context,
}, info) => {
  const first =
    'C\u00a0                G\nFirst lyric row\nAm                 Em\nSecond lyric row';
  const second = 'F                  C\nThird lyric row\nDm                 G\nFourth lyric row';
  const raw = first + '\n\n' + second;
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw Error('No database');
    };
  });
  page.on('dialog', (d) => d.accept());
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/');
  await expect(page.getByLabel('Subtitle format', { exact: true })).toHaveValue('text');
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const input = page.getByLabel('Lyrics with chords');
  await input.fill(raw);
  // Changing format before the first apply must not erase unapplied text.
  await page.getByLabel('Subtitle format', { exact: true }).selectOption('chords');
  await expect(input).toHaveValue(raw);
  await page.getByLabel('Subtitle format', { exact: true }).selectOption('text');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Use these lyrics', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(2);
  await expect(page.locator('.text-subtitle-preview').first()).toHaveCSS('white-space', 'pre');
  await page.locator('.cue-card summary').first().click();
  const editor = page.getByLabel('Subtitle 1 text', { exact: true });
  await expect(editor).toHaveValue(first);
  await expect(page.locator('.chord-edit')).toHaveCount(0);
  await editor.fill(first.replace('First lyric', 'Edited lyric'));
  await editor.press('Tab');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveValue(first);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const file = info.outputPath('blocks.json');
  await (await download).saveAs(file);
  const project = JSON.parse(await readFile(file, 'utf8'));
  expect(project.subtitleMode).toBe('text');
  expect(project.lyrics).toBe(raw);
  expect(project.cues.map((c: { text: string }) => c.text)).toEqual([first, second]);
  expect(
    project.cues.every(
      (c: { textBlock: boolean; chords: unknown[] }) => c.textBlock && c.chords.length === 0,
    ),
  ).toBe(true);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await expect(input).toHaveValue(raw);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Subtitle timing', exact: true }).click();
  await expect(page.locator('.timing-chord-lane')).toHaveCount(0);
  await page.getByRole('button', { name: 'Move subtitle 1', exact: true }).click();
  const expected = await page.locator('.video-stage canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement,
      ctx = canvas.getContext('2d')!,
      data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixels: number[] = [],
      box: number[] = [],
      ys = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 100) box.push(i / 4);
      if (data[i] > 180 && data[i + 1] > 180 && data[i + 2] > 90 && data[i + 3] > 100) {
        pixels.push(i / 4);
        ys.add(Math.floor(i / 4 / canvas.width));
      }
    }
    let groups = 0,
      previous = -2;
    for (const y of [...ys].sort((a, b) => a - b)) {
      if (y > previous + 1) groups++;
      previous = y;
    }
    return { pixels, box, groups };
  });
  expect(expected.groups).toBe(4);
  await page.screenshot({ path: info.outputPath('four-row-preview.png'), fullPage: true });
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const outputEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const output = info.outputPath('four-rows.webm');
  await (await outputEvent).saveAs(output);
  const frame = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      '1',
      '-i',
      output,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 8 * 1024 ** 2 },
  );
  const mask = new Set(expected.pixels);
  let intersection = 0,
    union = mask.size;
  for (const index of expected.box) {
    const n = index * 3;
    if (frame[n] > 180 && frame[n + 1] > 180 && frame[n + 2] > 90) {
      if (mask.has(index)) intersection++;
      else union++;
    }
  }
  expect(intersection / union).toBeGreaterThan(0.75);
});
