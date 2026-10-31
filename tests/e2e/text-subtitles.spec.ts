import { useSourceOnly } from './source-only';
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
  // A pasted sheet may put a blank between every pair. Preview/export still
  // need two complete pairs, while the source/JSON retain every blank.
  const raw = [first, second]
    .map(
      (block) =>
        block.split('\n').slice(0, 2).join('\n') + '\n\n' + block.split('\n').slice(2).join('\n'),
    )
    .join('\n\n');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw Error('No database');
    };
  });
  page.on('dialog', (d) => d.accept());
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/');
  await useSourceOnly(page);
  await expect(page.getByLabel('Subtitle format', { exact: true })).toHaveCount(0);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const input = page.getByLabel('Lyrics with chords');
  await input.fill(raw);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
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

test('multiline instrumental sections keep their own literal rows in preview, JSON and offline export', async ({
  page,
  context,
}, info) => {
  const intro = 'Intro : G D C G Em C G..\n        G D C G Em C G..';
  const verse = 'G         D\nFirst verse words\nEm        C\nSecond lyric words';
  const interlude = 'Int. G D C G Em C G..';
  const music =
    'Musik : G D C G Em C G..\n        G D C G Em C G..\n        D..C..G..G..\n        D..C..G..G..\n        D..C..G D Em..\n        C..D..G..C-C D-D';
  const outro = 'Outro : G D C G Em C G..\n        G D C G Em C G..';
  const raw = [intro, verse, interlude, verse, music, verse, outro, verse].join('\n\n');
  const expected = [
    intro,
    verse,
    interlude,
    verse,
    music.split('\n').slice(0, 4).join('\n'),
    music.split('\n').slice(4).join('\n'),
    verse,
    outro,
    verse,
  ];
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw Error('No database');
    };
  });
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill(raw);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(expected.length);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const file = info.outputPath('instrumentals.json');
  await (await download).saveAs(file);
  const project = JSON.parse(await readFile(file, 'utf8'));
  expect(project.lyrics).toBe(raw);
  expect(project.cues.map((c: { text: string }) => c.text)).toEqual(expected);
  expect(
    project.cues.every(
      (c: { textBlock: boolean; chords: unknown[] }) => c.textBlock && !c.chords.length,
    ),
  ).toBe(true);
  project.cues.forEach((c: { start: number; end: number }, i: number) => {
    if (i) expect(c.start).toBe(project.cues[i - 1].end);
  });
  await page.getByRole('button', { name: 'Subtitle timing', exact: true }).click();
  const samples = [];
  for (const index of [0, 1, 4, 7, 8]) {
    const at = Number((project.cues[index].start + 0.1).toFixed(2));
    await page.getByLabel('Playhead', { exact: true }).fill(String(at));
    await expect
      .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).currentTime))
      .toBeCloseTo(at, 2);
    await expect(page.locator('.cue-card.cue-active')).toHaveCount(1);
    await page.waitForTimeout(80);
    const mask = await page.locator('.video-stage canvas').evaluate((node) => {
      const c = node as HTMLCanvasElement,
        data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const pixels: number[] = [],
        box: number[] = [],
        ys = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 100) box.push(i / 4);
        if (data[i] > 180 && data[i + 1] > 180 && data[i + 2] > 90 && data[i + 3] > 100) {
          pixels.push(i / 4);
          ys.add(Math.floor(i / 4 / c.width));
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
    expect(mask.groups).toBe(expected[index].split('\n').length);
    samples.push({ at, ...mask });
  }
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const output = info.outputPath('instrumentals.webm');
  await (await event).saveAs(output);
  for (const mask of samples) {
    const frame = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-ss',
        String(mask.at),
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
    const wanted = new Set(mask.pixels);
    let intersection = 0,
      union = wanted.size;
    for (const pixel of mask.box) {
      const n = pixel * 3;
      if (frame[n] > 180 && frame[n + 1] > 180 && frame[n + 2] > 90) {
        if (wanted.has(pixel)) intersection++;
        else union++;
      }
    }
    expect(intersection / union, `instrumental/verse export at ${mask.at}s`).toBeGreaterThan(0.8);
  }
});

test('unlabelled instrumentals, wrapped lyrics and notes keep complete units on reopen', async ({
  page,
}, info) => {
  const run = 'G D\nEm C\nD G';
  const a = 'C\nFirst words\ncontinued words',
    b = 'G\nNext words\ncontinued again';
  const divider = '--------------\n[[[ORIGINAL CHORD]]]\n--------------';
  const verse = 'F C\nThird words\nDm G\nFourth words';
  const expected = ['Capo ♪ fret 2', run, '(Reff II)', a, b, divider, verse];
  const raw = expected.join('\n\n');
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill(raw);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(expected.length);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const file = info.outputPath('wrapped.json');
  await (await download).saveAs(file);
  const p = JSON.parse(await readFile(file, 'utf8'));
  expect(p.lyrics).toBe(raw);
  expect(p.cues.map((c: { text: string }) => c.text)).toEqual(expected);
  // A former automatic four-row import contains the same ordered row stream,
  // but its old chunk boundaries split pairs. It must repair without data loss.
  const rows = raw.split('\n').filter((r) => r.trim());
  const chunks = Array.from({ length: Math.ceil(rows.length / 4) }, (_, i) =>
    rows.slice(i * 4, i * 4 + 4).join('\n'),
  );
  const old = {
    ...p,
    cues: chunks.map((text, i) => ({
      ...p.cues[0],
      id: 'legacy-' + i,
      text,
      start: (i * p.source.duration) / chunks.length,
      end: ((i + 1) * p.source.duration) / chunks.length,
    })),
  };
  await page.getByTestId('project-input').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await expect(page.locator('.cue-card')).toHaveCount(expected.length);
  const repairedEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const repairedFile = info.outputPath('repaired.json');
  await (await repairedEvent).saveAs(repairedFile);
  const repaired = JSON.parse(await readFile(repairedFile, 'utf8'));
  expect(repaired.cues.map((c: { text: string }) => c.text)).toEqual(expected);
  expect(repaired.lyrics).toBe(raw);
  expect(JSON.parse(repaired.originalProject)).toEqual(old);
  repaired.cues.forEach((c: { start: number; end: number }, i: number) => {
    if (i) expect(c.start).toBe(repaired.cues[i - 1].end);
    expect(c.end).toBeGreaterThan(c.start);
  });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(raw);
  await expect(page.locator('.cue-card')).toHaveCount(expected.length);
});
