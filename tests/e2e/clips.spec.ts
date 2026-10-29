import { useChordEvents } from './legacy-subtitles';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const source = path.resolve('tests/fixtures/source.webm');
const vfr = path.resolve('tests/fixtures/source-vfr.webm');
async function open(page: Page, file = source) {
  await page.goto('/');
  await page.getByTestId('video-input').setInputFiles(file);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
}
async function seek(page: Page, at: number, sourceTime?: number) {
  await page.getByLabel('Playhead', { exact: true }).evaluate((node, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      node,
      String(value),
    );
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, at);
  if (sourceTime !== undefined)
    await expect
      .poll(() => page.locator('video').evaluate((node) => (node as HTMLVideoElement).currentTime))
      .toBeCloseTo(sourceTime, 2);
  await page.waitForTimeout(100);
}
async function split(page: Page, at: number) {
  await seek(page, at);
  await page.getByRole('button', { name: 'Split', exact: true }).click();
}
async function save(page: Page, file: string) {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await (await event).saveAs(file);
  return JSON.parse(await readFile(file, 'utf8'));
}
async function reorder(page: Page, from: number, to: number, cancel?: 'Escape' | 'Control+z') {
  const handle = page.getByRole('button', { name: `Select clip ${from}`, exact: true });
  const target = page.locator('.clip-block').nth(to - 1);
  const first = (await handle.boundingBox())!;
  const last = (await target.boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width * (from < to ? 0.85 : 0.15), last.y + last.height / 2, {
    steps: 12,
  });
  if (cancel) await page.keyboard.press(cancel);
  await page.mouse.up();
}
async function trim(
  page: Page,
  handle: Locator,
  seconds: number,
  cancel?: 'Escape' | 'Control+z',
  hold = false,
) {
  let recovered: unknown;
  if (hold) {
    await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
    recovered = await page.evaluate(
      async () =>
        JSON.parse(
          await (
            await (
              await (await navigator.storage.getDirectory()).getFileHandle('recovery.json')
            ).getFile()
          ).text(),
        ).clips,
    );
  }
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const total = Number(await page.getByLabel('Playhead', { exact: true }).getAttribute('max'));
  const width = (await page.locator('.clip-content').boundingBox())!.width;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (seconds * width) / total, y, { steps: 12 });
  if (hold) {
    await page.keyboard.press('s');
    await page.waitForTimeout(900);
    await expect(page.locator('.save-status')).toHaveText('Editing — release to save');
    const current = await page.evaluate(
      async () =>
        JSON.parse(
          await (
            await (
              await (await navigator.storage.getDirectory()).getFileHandle('recovery.json')
            ).getFile()
          ).text(),
        ).clips,
    );
    expect(current).toEqual(recovered);
  }
  if (cancel) await page.keyboard.press(cancel);
  await page.mouse.up();
}

test('clip gestures, keyboard edits and recovery keep stable selection and one undo per drag', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open(page);
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Keep these [G]source anchors');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await split(page, 2);
  await split(page, 4);
  const original = await save(page, info.outputPath('original.json'));
  await reorder(page, 1, 3);
  let result = await save(page, info.outputPath('reordered.json'));
  expect(result.clips.map((c: { id: string }) => c.id)).toEqual([
    original.clips[1].id,
    original.clips[2].id,
    original.clips[0].id,
  ]);
  await expect(page.locator('.clip-selected')).toHaveAttribute(
    'data-clip-id',
    original.clips[0].id,
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  result = await save(page, info.outputPath('undone.json'));
  expect(result.clips).toEqual(original.clips);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await reorder(page, 3, 1, 'Escape');
  await expect(page.locator('.clip-selected')).toHaveAttribute(
    'data-clip-id',
    original.clips[0].id,
  );
  await reorder(page, 3, 1, 'Control+z');
  result = await save(page, info.outputPath('canceled.json'));
  expect(result.clips.map((c: { id: string }) => c.id)).toEqual([
    original.clips[1].id,
    original.clips[2].id,
    original.clips[0].id,
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await trim(
    page,
    page.getByRole('button', { name: 'Trim clip 1 start', exact: true }),
    0.5,
    undefined,
    true,
  );
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.5');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await trim(
    page,
    page.getByRole('button', { name: 'Trim clip 1 start', exact: true }),
    0.3,
    'Escape',
  );
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.5');
  // Focusing the handle commits a still-focused numeric field before taking the drag snapshot.
  await page.getByLabel('Clip source start', { exact: true }).fill('0.6');
  await trim(page, page.getByRole('button', { name: 'Trim clip 1 start', exact: true }), 0.2);
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.8');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.6');
  await page.getByRole('button', { name: 'Trim clip 1 start', exact: true }).press('ArrowLeft');
  expect(
    Number(await page.getByLabel('Clip source start', { exact: true }).inputValue()),
  ).toBeCloseTo(17 / 30, 3);
  await page.getByRole('button', { name: 'Select clip 1', exact: true }).press('Alt+ArrowRight');
  await expect(page.locator('.clip-selected')).toHaveAttribute(
    'data-clip-id',
    original.clips[0].id,
  );
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.567');
  await page.getByLabel('Clip source end', { exact: true }).focus();
  await page.keyboard.press('Delete'); // Input focus must guard destructive timeline keys.
  await expect(page.locator('.clip-block')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Select clip 2', exact: true }).click();
  const saved = await save(page, info.outputPath('edited.json'));
  expect(saved.cues).toEqual(original.cues);
  expect(saved.source).toEqual(original.source);
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  const restored = await save(page, info.outputPath('restored.json'));
  expect(restored.clips).toEqual(saved.clips);
  expect(restored.cues).toEqual(saved.cues);
  await page.getByRole('button', { name: 'Zoom in clips', exact: true }).click();
  await page.locator('.clip-scroll').evaluate((node) => {
    node.scrollLeft = 200;
  });
  await trim(
    page,
    page.getByRole('button', { name: 'Trim clip 2 start', exact: true }),
    0.2,
    'Control+z',
  );
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.567');
  await trim(page, page.getByRole('button', { name: 'Trim clip 2 start', exact: true }), 0.2);
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.767');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByLabel('Clip source start', { exact: true })).toHaveValue('0.567');
  await page.screenshot({ path: info.outputPath('clip-timeline.png'), fullPage: true });
});

test('ripple delete clears the final preview and restore/undo retain the original source', async ({
  page,
}, info) => {
  await open(page);
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Visible line');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await split(page, 2);
  const before = Number(await page.getByLabel('Playhead', { exact: true }).getAttribute('max'));
  await page.getByRole('button', { name: 'Select clip 1', exact: true }).click();
  await page.getByRole('button', { name: 'Ripple delete selected clip', exact: true }).click();
  await expect
    .poll(async () =>
      Number(await page.getByLabel('Playhead', { exact: true }).getAttribute('max')),
    )
    .toBeCloseTo(before - 2, 8);
  await seek(page, 0.5, 2.5);
  await page.getByRole('button', { name: 'Select clip 1', exact: true }).press('Delete');
  await expect(page.locator('.clip-block')).toHaveCount(0);
  await expect(page.getByText('All clips removed.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await expect
    .poll(() =>
      page.locator('.video-stage canvas').evaluate((node) => {
        const canvas = node as HTMLCanvasElement;
        return canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((value) => value !== 0);
      }),
    )
    .toBe(false);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.clip-block')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.getByRole('button', { name: 'Restore full source', exact: true }).click();
  const saved = await save(page, info.outputPath('full-source.json'));
  expect(saved.clips).toEqual([{ id: expect.any(String), start: 0, end: saved.source.duration }]);
  expect(saved.cues).toHaveLength(1);
});

test('VFR cuts, drag trims, reorder and repeat match native preview, offline export and audio', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  const timestamps = JSON.parse(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'frame=best_effort_timestamp_time',
        '-of',
        'json',
        vfr,
      ],
      { encoding: 'utf8' },
    ),
  ).frames.map((f: { best_effort_timestamp_time: string }) => Number(f.best_effort_timestamp_time));
  const deltas = new Set(
    timestamps.slice(1).map((t: number, n: number) => (t - timestamps[n]).toFixed(3)),
  );
  expect(deltas.size).toBeGreaterThan(2); // Actual varying frame timestamps, not only a VFR label.
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4173'))
      external.push(r.url());
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw new Error('No database allowed');
    };
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open(page, vfr);
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Across [G]every [Am]cut');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.locator('.cue-card summary').click();
  for (const [label, value] of [
    ['Line 1 start', '.5'],
    ['Line 1 end', '4.5'],
    ['C time', '.5'],
    ['G time', '2.5'],
    ['Am time', '4.2'],
  ]) {
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(label, { exact: true }).press('Tab');
  }
  const original = await save(page, info.outputPath('vfr-original.json'));
  await split(page, 2);
  await split(page, 4);
  await trim(page, page.getByRole('button', { name: 'Trim clip 1 start', exact: true }), 0.5);
  await page.getByRole('button', { name: 'Select clip 3', exact: true }).click();
  await trim(
    page,
    page.getByRole('button', { name: 'Trim clip 3 end', exact: true }),
    5 - Number(await page.getByLabel('Clip source end', { exact: true }).inputValue()),
  );
  await reorder(page, 3, 1);
  await page.getByRole('button', { name: 'Repeat selected clip', exact: true }).click();
  const saved = await save(page, info.outputPath('vfr-edited.json'));
  expect(saved.clips.map((c: { start: number; end: number }) => [c.start, c.end])).toEqual([
    [4, 5],
    [4, 5],
    [0.5, 2],
    [2, 4],
  ]);
  expect(saved.cues).toEqual(original.cues);
  expect(saved.source).toEqual(original.source);
  // Exact cut boundaries choose the next range; the final endpoint uses the last included sample.
  for (const [at, expected] of [
    [1, 4],
    [2, 0.5],
    [3.5, 2],
    [5.5, 4 - 1 / 30],
  ])
    await seek(page, at, expected);
  await seek(page, 0.85, 4.85);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => {
    const value = Number(
      (document.querySelector('[aria-label="Playhead"]') as HTMLInputElement).value,
    );
    return value > 1.1 && value < 1.6 && document.querySelector('video')!.currentTime > 4.1;
  });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const samples = [];
  for (const [at, sourceAt, color, frequency] of [
    [0.3, 4.3, 2, 880],
    [0.8, 4.8, 2, 880],
    [1.3, 4.3, 2, 880],
    [1.8, 4.8, 2, 880],
    [2.3, 0.8, 0, 220],
    [4.3, 2.8, 1, 440],
  ]) {
    await seek(page, at, sourceAt);
    const mask = await page.locator('.video-stage canvas').evaluate((node) => {
      const canvas = node as HTMLCanvasElement;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      const foreground: number[] = [];
      const from = Math.floor(canvas.height * 0.65) * canvas.width;
      for (let n = from; n < canvas.width * canvas.height; n++) {
        const i = n * 4;
        if (pixels[i] > 180 && pixels[i + 1] > 180 && pixels[i + 2] > 90 && pixels[i + 3] > 200)
          foreground.push(n);
      }
      return { foreground, from, width: canvas.width, height: canvas.height };
    });
    expect(mask.foreground.length > 0).toBe(sourceAt < 4.5);
    samples.push({ at, color, frequency, mask });
  }
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const output = info.outputPath('vfr-tutorial.webm');
  await (await event).saveAs(output);
  const probe = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_format', '-of', 'json', output], {
      encoding: 'utf8',
    }),
  );
  expect(Number(probe.format.duration)).toBeCloseTo(5.5, 1);
  const pcm = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vn', '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'],
    { maxBuffer: 8 * 1024 ** 2 },
  );
  const audio = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  for (const { at, color, frequency, mask } of samples) {
    const frame = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-ss',
        String(at),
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
    const center = (Math.floor(mask.height / 3) * mask.width + Math.floor(mask.width / 2)) * 3;
    expect(frame[center + color]).toBeGreaterThan(180);
    for (const channel of [0, 1, 2].filter((n) => n !== color))
      expect(frame[center + channel]).toBeLessThan(60);
    const expected = new Set(mask.foreground);
    let intersection = 0,
      union = expected.size,
      actual = 0;
    for (let n = mask.from; n < mask.width * mask.height; n++) {
      const i = n * 3;
      if (frame[i] > 180 && frame[i + 1] > 180 && frame[i + 2] > 90) {
        actual++;
        if (expected.has(n)) intersection++;
        else union++;
      }
    }
    if (expected.size) expect(intersection / union).toBeGreaterThan(0.7);
    else expect(actual).toBeLessThan(5);
    let crossings = 0;
    const first = Math.floor((at + 0.03) * 48000),
      count = 7200;
    for (let n = first + 1; n < first + count; n++)
      if (audio[n - 1] <= 0 && audio[n] > 0) crossings++;
    expect(Math.abs(crossings / (count / 48000) - frequency)).toBeLessThan(15);
  }
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
