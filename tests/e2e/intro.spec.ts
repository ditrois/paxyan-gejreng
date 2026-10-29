import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

async function seek(page: Page, at: number) {
  await page.getByLabel('Playhead', { exact: true }).fill(String(at));
}
async function save(page: Page, file: string) {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await (await event).saveAs(file);
  return JSON.parse(await readFile(file, 'utf8'));
}
async function configure(page: Page) {
  await page.getByRole('tab', { name: 'Style', exact: true }).click();
  await page
    .getByLabel('Song title', { exact: true })
    .fill('A Long Song Title — Every Word Appears On The Intro');
  await page.getByLabel('Song artist', { exact: true }).fill('Example Artist & Guitar Teacher');
  await page.getByLabel('Add 10-second intro', { exact: true }).check();
  await expect(
    page.getByRole('button', { name: 'Preview 10-second intro', exact: true }),
  ).toBeVisible();
}
const frame = (file: string, at: number) =>
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      String(at),
      '-i',
      file,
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

for (const sampleRate of [44100, 48000])
  test(`20-second still, intro playback/recovery and offline export retain title, cues, cuts and ${sampleRate} Hz audio`, async ({
    page,
    context,
  }, info) => {
    page.on('dialog', (d) => d.accept());
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
      indexedDB.open = () => {
        throw Error('No database');
      };
    });
    const source = info.outputPath('red-green-blue.mp4');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x9b2525:s=640x360:r=30:d=20',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x259b45:s=640x360:r=30:d=2',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x25359b:s=640x360:r=30:d=2',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:sample_rate=${sampleRate}:duration=24`,
      '-filter_complex',
      '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
      '-map',
      '[v]',
      '-map',
      '3:a',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      source,
    ]);
    await page.setViewportSize({ width: 1440, height: 1280 });
    await page.goto('/');
    await page.getByTestId('video-input').setInputFiles(source);
    await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
    const raw = 'C G\nFirst lyric\nAm F\nSecond lyric';
    await page.getByLabel('Lyrics with chords').fill(raw);
    await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
    await configure(page);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByLabel('Add 10-second intro', { exact: true })).not.toBeChecked();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.getByLabel('Add 10-second intro', { exact: true })).toBeChecked();
    const manifest = info.outputPath('intro.json'),
      p = await save(page, manifest);
    const cues = structuredClone(p.cues);
    p.clips = [
      { id: 'later', start: 2, end: 3 },
      { id: 'first', start: 0, end: 1 },
      { id: 'repeat', start: 2, end: 3 },
    ];
    p.audio = { muted: false, volume: 0.5, fadeIn: 0.4, fadeOut: 0.4 };
    p.song.show = false;
    await writeFile(manifest, JSON.stringify(p));
    await page.getByTestId('project-input').setInputFiles(manifest);
    await page.getByTestId('video-input').setInputFiles(source);
    await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
    const green = () =>
      page.locator('.video-stage canvas').evaluate((c) => {
        const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(40, 40, 1, 1).data;
        return d[1] > d[0] * 2 && d[1] > d[2] * 1.5;
      });
    await expect.poll(green).toBe(true);
    await expect(page.getByLabel('Playhead', { exact: true })).toHaveAttribute('max', '13');
    const expected = await page.locator('.video-stage canvas').evaluate((c) => {
      const canvas = c as HTMLCanvasElement,
        d = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data,
        mask: number[] = [];
      for (let i = 0; i < d.length; i += 4)
        if (d[i] > 180 && d[i + 1] > 180 && d[i + 2] > 90) mask.push(i / 4);
      return mask;
    });
    expect(expected.length).toBeGreaterThan(3000);
    await page.screenshot({ path: info.outputPath('intro-preview.png'), fullPage: true });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect
      .poll(async () => +(await page.getByLabel('Playhead', { exact: true }).inputValue()))
      .toBeGreaterThan(0.4);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const paused = +(await page.getByLabel('Playhead', { exact: true }).inputValue());
    await page.waitForTimeout(250);
    expect(+(await page.getByLabel('Playhead', { exact: true }).inputValue())).toBeCloseTo(
      paused,
      2,
    );
    await seek(page, 9.8);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect
      .poll(async () => +(await page.getByLabel('Playhead', { exact: true }).inputValue()))
      .toBeGreaterThan(10.1);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    for (const [output, input] of [
      [10.5, 2.5],
      [11.5, 0.5],
      [12.5, 2.5],
    ]) {
      await seek(page, output);
      await expect
        .poll(() =>
          page.locator('.video-stage video').evaluate((v) => (v as HTMLVideoElement).currentTime),
        )
        .toBeCloseTo(input, 2);
    }
    await page.getByRole('button', { name: 'Subtitle timing', exact: true }).click();
    await expect(page.getByLabel('Playhead', { exact: true })).toHaveAttribute('max', '24');
    await page.getByRole('button', { name: 'Edited clips', exact: true }).click();
    const saved = await save(page, info.outputPath('checked.json'));
    expect(saved.cues).toEqual(cues);
    expect(saved.intro).toEqual({ enabled: true });
    expect(saved.song.artist).toBe(p.song.artist);
    expect(saved).not.toHaveProperty('introFrame');
    await expect(page.locator('.save-status')).toHaveText('Saved on this device');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId('video-input').setInputFiles(source);
    await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
    await expect.poll(green).toBe(true);
    await page.getByRole('button', { name: 'Export video', exact: true }).click();
    await page.getByLabel('Export format', { exact: true }).selectOption('webm');
    await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
    const output = info.outputPath('intro.webm');
    await (await download).saveAs(output);
    const probe = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
        { encoding: 'utf8' },
      ),
    );
    expect(Number(probe.format.duration)).toBeCloseTo(13, 1);
    expect(probe.streams.map((s: { codec_name: string }) => s.codec_name)).toEqual(
      expect.arrayContaining(['vp9', 'opus']),
    );
    const a = frame(output, 1),
      b = frame(output, 9.9),
      body = frame(output, 10.1);
    const pixel = (data: Buffer) =>
      Array.from(data.subarray((40 * 1280 + 40) * 3, (40 * 1280 + 40) * 3 + 3));
    expect(pixel(a)[1]).toBeGreaterThan(pixel(a)[0] * 2);
    expect(pixel(b)).toEqual(pixel(a));
    expect(pixel(body)[0]).toBeGreaterThan(pixel(body)[1] * 2);
    const mask = new Set(expected);
    let intersection = 0,
      union = mask.size;
    for (let i = 0; i < a.length; i += 3)
      if (a[i] > 180 && a[i + 1] > 180 && a[i + 2] > 90) {
        if (mask.has(i / 3)) intersection++;
        else union++;
      }
    expect(intersection / union).toBeGreaterThan(0.75);
    const decode = (file: string) => {
      const b = execFileSync(
        'ffmpeg',
        ['-v', 'error', '-i', file, '-vn', '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'],
        { maxBuffer: 8 * 1024 ** 2 },
      );
      return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
    };
    const audio = decode(output),
      original = decode(source),
      rms = (data: Float32Array, at: number) => {
        let sum = 0;
        const start = Math.floor(at * 48000);
        for (let n = start; n < start + 1920; n++) sum += data[n] ** 2;
        return Math.sqrt(sum / 1920);
      };
    expect(rms(audio, 1)).toBeLessThan(0.0001);
    expect(rms(audio, 9.5)).toBeLessThan(0.0001);
    for (const [out, src] of [
      [10.08, 2.08],
      [10.5, 2.5],
      [12.8, 2.8],
    ]) {
      const center = out - 10 + 0.02,
        gain = 0.5 * Math.min(1, center / 0.4, (3 - center) / 0.4);
      expect(Math.abs(rms(audio, out) / rms(original, src) - gain)).toBeLessThan(0.04);
    }
  });

test('short rotated sources use the last frame and title/artist are required for intro export', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByTestId('video-input')
    .setInputFiles(path.resolve('tests/fixtures/source-rotated.mp4'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'Style', exact: true }).click();
  await page.getByLabel('Add 10-second intro', { exact: true }).check();
  await expect(
    page.getByText('This video ends at or before 00:20.', { exact: false }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.locator('.video-stage video').evaluate((v) => (v as HTMLVideoElement).currentTime),
    )
    .toBeCloseTo(1.499, 2);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Export (MP4|WEBM)$/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
  await page.getByLabel('Song title', { exact: true }).fill('Short source');
  await page.getByLabel('Song artist', { exact: true }).fill('Demo Artist');
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await page.getByRole('button', { name: '9:16', exact: true }).click();
  await expect(page.getByLabel('Playhead', { exact: true })).toHaveAttribute('max', '11.5');
  await expect(
    page.getByRole('button', { name: 'Preview 10-second intro', exact: true }),
  ).toBeVisible();
});
