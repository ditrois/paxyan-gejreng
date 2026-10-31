import { useSourceOnly } from './source-only';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const source = path.resolve('tests/fixtures/source.webm');

test('local import, cue correction, edits, JSON round-trip and offline video export', async ({
  page,
  context,
}, testInfo) => {
  const errors: string[] = [];
  const egress: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:4173') && /^https?:/.test(request.url()))
      egress.push(request.url());
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw new Error('An application database must not be used');
    };
  });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/');
  await useSourceOnly(page);
  await expect(page.getByRole('heading', { name: 'Make every chord count.' })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible({ timeout: 30000 });
  await page
    .getByLabel('Lyrics with chords')
    .fill(
      'C G\nA little light\nAm F\nAcross the water\n\nF C\nBring us home\nDm G\nWith every note\n\nC G\nOne more verse\nF C\nAnd one last song',
    );
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(3);
  await page.locator('.cue-card summary').first().click();
  await page.getByLabel('Subtitle 1 end', { exact: true }).fill('2.25');
  await page.getByLabel('Subtitle 1 end', { exact: true }).press('Tab');
  await expect(page.getByLabel('Subtitle 1 end', { exact: true })).toHaveValue('2.25');
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await page.getByRole('button', { name: '1:1', exact: true }).click();
  await page.getByLabel('Clip source start', { exact: true }).fill('0.5');
  await page.getByLabel('Clip source start', { exact: true }).press('Tab');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Split at playhead', exact: true }).click();
  await expect(page.locator('.clip-block')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.clip-block')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.clip-block')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Lyrics & chords' }).click();
  await page.screenshot({ path: testInfo.outputPath('editor.png'), fullPage: true });

  const jsonEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const jsonDownload = await jsonEvent;
  const jsonPath = testInfo.outputPath('session.guitarproject.json');
  await jsonDownload.saveAs(jsonPath);
  const project = JSON.parse(await readFile(jsonPath, 'utf8'));
  expect(project.aspect).toBe('1:1');
  expect(project.clips.length).toBe(2);
  expect(project.cues[0].start).toBe(0);
  expect(project.cues[0].end).toBe(2.25);
  expect(project.cues[1].start).toBe(2.25);
  expect(project.source.fingerprint).toBeTruthy();
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('project-input').setInputFiles(jsonPath);
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export video', exact: true })).toBeDisabled();
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.locator('.clip-block')).toHaveCount(2);

  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled({
    timeout: 15000,
  });
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  // All media and render code has now loaded; enforce no network while the actual encoder runs.
  await context.setOffline(true);
  const exportEvent = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const result = await exportEvent;
  const output = testInfo.outputPath('tutorial.webm');
  await result.saveAs(output);
  expect(await result.failure()).toBeNull();
  const probe = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  );
  const v = probe.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
  const a = probe.streams.find((s: { codec_type: string }) => s.codec_type === 'audio');
  expect(v.width).toBe(720);
  expect(v.height).toBe(720);
  expect(v.codec_name).toBe('vp9');
  expect(a.codec_name).toBe('opus');
  expect(Number(probe.format.duration)).toBeCloseTo(5.5, 1);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Make every chord count.' })).toBeVisible();
  await expect(page.getByText('Recovered your local session.', { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
  expect(egress).toEqual([]);
});

test('rejects malformed projects without losing the current session', async ({ page }) => {
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('project-input').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":999,"name":"invalid"}'),
  });
  await expect(page.getByText('Cannot open project:', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Project name')).toHaveValue('Untitled session');
});

test('cancels an export, retries locally and preserves a muted audio track', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await page.getByLabel('Mute source audio', { exact: true }).check();
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel processing', exact: true }).click();
  await expect(page.locator('.job-panel')).toHaveCount(0, { timeout: 10000 });
  expect(downloads).toBe(0);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const result = await event;
  const output = testInfo.outputPath('muted.webm');
  await result.saveAs(output);
  const samples = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vn', '-f', 'f32le', '-ac', '1', '-'],
    { maxBuffer: 8 * 1024 ** 2 },
  );
  const floats = new Float32Array(samples.buffer, samples.byteOffset, samples.byteLength / 4);
  let peak = 0;
  for (const value of floats) peak = Math.max(peak, Math.abs(value));
  expect(floats.length).toBeGreaterThan(200_000);
  expect(peak).toBeLessThan(0.00001);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear export cache', exact: true }).click();
  await expect(page.getByText('Removed 1 cached export(s).', { exact: false })).toBeVisible();
});

test('detects a stale concurrent-tab recovery write', async ({ page, context }) => {
  await page.goto('/');
  await useSourceOnly(page);
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByText('Saved on this device', { exact: true })).toBeVisible();
  await page.getByLabel('Project name', { exact: true }).fill('First tab revision');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await second.getByLabel('Project name', { exact: true }).fill('Stale second tab');
  await expect(second.getByText('Another tab changed recovery.', { exact: false })).toBeVisible();
  second.once('dialog', (dialog) => dialog.accept());
  await second.reload();
  await expect(second.getByLabel('Project name', { exact: true })).toHaveValue(
    'First tab revision',
  );
});

test('writes a finalized export to a structured-cloned file handle', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getFileHandle('chosen-output.webm', {
          create: true,
        }),
    });
  });
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await expect(page.getByText('Video exported to your chosen file.', { exact: true })).toBeVisible({
    timeout: 30000,
  });
  const bytes = await page.evaluate(
    async () =>
      (
        await (
          await (await navigator.storage.getDirectory()).getFileHandle('chosen-output.webm')
        ).getFile()
      ).size,
  );
  expect(bytes).toBeGreaterThan(1000);
});
