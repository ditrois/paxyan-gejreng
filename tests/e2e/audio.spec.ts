import { useSourceOnly } from './source-only';
import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

test('44.1 kHz AAC source exports at 48 kHz with gain and fades on the output timeline', async ({
  page,
}, info) => {
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  const source = path.resolve('tests/fixtures/source-44100.mp4');
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const manifest = info.outputPath('audio.json');
  await (await save).saveAs(manifest);
  const project = JSON.parse(await readFile(manifest, 'utf8'));
  project.audio = { volume: 0.5, muted: false, fadeIn: 0.4, fadeOut: 0.4 };
  project.exportQuality = 'small';
  await writeFile(manifest, JSON.stringify(project));
  await page.getByTestId('project-input').setInputFiles(manifest);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByLabel('Export quality', { exact: true })).toHaveValue('small');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const output = info.outputPath('audio.webm');
  await (await event).saveAs(output);
  const probe = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  );
  expect(
    probe.streams.find((s: { codec_type: string }) => s.codec_type === 'audio').sample_rate,
  ).toBe('48000');
  const total = project.clips[0].end - project.clips[0].start;
  expect(Number(probe.format.duration)).toBeCloseTo(total, 1);
  const decode = (file: string) => {
    const data = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-vn', '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'],
      { maxBuffer: 4 * 1024 ** 2 },
    );
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  };
  const before = decode(source),
    after = decode(output);
  const rms = (data: Float32Array, at: number) => {
    let sum = 0;
    const first = Math.floor(at * 48000),
      count = 1920;
    for (let n = first; n < first + count; n++) sum += data[n] * data[n];
    return Math.sqrt(sum / count);
  };
  for (const at of [0.18, 0.8, total - 0.22]) {
    const center = at + 0.02,
      gain = 0.5 * Math.min(1, center / 0.4, (total - center) / 0.4);
    expect(Math.abs(rms(after, at) / rms(before, at) - gain)).toBeLessThan(0.035);
  }
});

test('native H.264 exports a finalized progressive MP4 when that encoder is available', async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  await page.goto('/');
  await useSourceOnly(page);
  await page
    .getByTestId('video-input')
    .setInputFiles(path.resolve('tests/fixtures/source-rotated.mp4'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByText('Checking local codec support…', { exact: true })).toHaveCount(0);
  // Codec availability is device-dependent. Never substitute or drop source audio.
  test.skip(
    await page.locator('option[value="mp4"]').isDisabled(),
    'This browser has no native H.264 encoder; WebM remains covered.',
  );
  await page.getByLabel('Export format', { exact: true }).selectOption('mp4');
  const exportButton = page.getByRole('button', { name: 'Export MP4', exact: true });
  await expect(exportButton).toBeEnabled();
  const event = page.waitForEvent('download');
  await exportButton.click();
  const output = info.outputPath('progressive.mp4');
  await (await event).saveAs(output);
  const bytes = await readFile(output);
  const boxes: string[] = [];
  for (let at = 0; at + 8 <= bytes.length;) {
    let size = bytes.readUInt32BE(at);
    const type = bytes.toString('ascii', at + 4, at + 8);
    if (size === 1) size = Number(bytes.readBigUInt64BE(at + 8));
    if (!size) size = bytes.length - at;
    expect(size).toBeGreaterThanOrEqual(8);
    expect(at + size).toBeLessThanOrEqual(bytes.length);
    boxes.push(type);
    at += size;
  }
  expect(boxes).toContain('mdat');
  expect(boxes.indexOf('moov')).toBeGreaterThan(boxes.indexOf('mdat'));
  const probe = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  );
  expect(probe.streams[0].codec_name).toBe('h264');
  expect(
    probe.streams.filter((s: { codec_type: string }) => s.codec_type === 'audio'),
  ).toHaveLength(0);
  expect(Number(probe.format.duration)).toBeCloseTo(1.5, 1);
});
