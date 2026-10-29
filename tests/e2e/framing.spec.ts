import { useChordEvents } from './legacy-subtitles';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

async function range(page: Page, name: string, value: number) {
  const field = page.getByLabel(name, { exact: true });
  await field.focus();
  await field.fill(String(value));
  await field.press('Tab');
}
for (const rotated of [false, true])
  test(`crop geometry matches offline output for ${rotated ? 'rotated portrait' : 'landscape'} source`, async ({
    page,
    context,
  }, info) => {
    page.on('dialog', (d) => d.accept());
    await page.addInitScript(() =>
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
    );
    await page.goto('/');
    await page
      .getByTestId('video-input')
      .setInputFiles(path.resolve(`tests/fixtures/source${rotated ? '-rotated.mp4' : '.webm'}`));
    await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
    await useChordEvents(page);
    await page.getByLabel('Lyrics with chords').fill('[C]Keep the timing');
    await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
    await page.getByRole('tab', { name: 'Video', exact: true }).click();
    await page.getByRole('button', { name: rotated ? '9:16' : '1:1', exact: true }).click();
    await page.getByLabel('Framing', { exact: true }).selectOption('cover');
    await range(page, 'Horizontal position', 0.9);
    await range(page, 'Vertical position', 0.2);
    await range(page, 'Crop zoom', 1.5);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByLabel('Crop zoom', { exact: true })).toHaveValue('1');
    await expect(page.getByLabel('Horizontal position', { exact: true })).toHaveValue('0.9');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByLabel('Playhead', { exact: true }).evaluate((node) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(node, '.5');
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(150);
    if (rotated) {
      await page.getByRole('button', { name: 'Export video', exact: true }).click();
      await page.getByLabel('Export resolution', { exact: true }).selectOption('1080');
      await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
    }
    const expected = await page.locator('video').evaluate((v) => {
      const video = v as HTMLVideoElement,
        stage = video.parentElement!;
      const overlay = stage.querySelector('canvas')!;
      const canvas = document.createElement('canvas');
      canvas.width = overlay.width;
      canvas.height = overlay.height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#080a08';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const style = getComputedStyle(video);
      ctx.drawImage(
        video,
        (parseFloat(style.left) / stage.clientWidth) * canvas.width,
        (parseFloat(style.top) / stage.clientHeight) * canvas.height,
        (parseFloat(style.width) / stage.clientWidth) * canvas.width,
        (parseFloat(style.height) / stage.clientHeight) * canvas.height,
      );
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const pixels: number[] = [];
      for (let y = 20; y < canvas.height * 0.6; y += 13)
        for (let x = 20; x < canvas.width - 20; x += 13) {
          const i = (y * canvas.width + x) * 4;
          pixels.push(x, y, data[i], data[i + 1], data[i + 2]);
        }
      return { width: canvas.width, height: canvas.height, pixels };
    });
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const file = info.outputPath('framed.json');
    await (await event).saveAs(file);
    const project = JSON.parse(await readFile(file, 'utf8'));
    expect(project.framing).toEqual({ x: 0.9, y: 0.2, zoom: 1.5 });
    expect(project.cues[0].start).toBe(0);
    if (rotated) expect([project.source.width, project.source.height]).toEqual([360, 640]);
    await page.getByTestId('project-input').setInputFiles(file);
    await page
      .getByTestId('video-input')
      .setInputFiles(path.resolve(`tests/fixtures/source${rotated ? '-rotated.mp4' : '.webm'}`));
    await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
    await expect(page.getByLabel('Crop zoom', { exact: true })).toHaveValue('1.5');
    await page.getByRole('button', { name: 'Export video', exact: true }).click();
    await page.getByLabel('Export format', { exact: true }).selectOption('webm');
    await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
    await context.setOffline(true);
    const exportEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
    const output = info.outputPath('crop.webm');
    await (await exportEvent).saveAs(output);
    const frame = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-ss',
        '0.5',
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
      { maxBuffer: 16 * 1024 ** 2 },
    );
    expect(frame.length).toBe(expected.width * expected.height * 3);
    let difference = 0,
      count = 0;
    for (let n = 0; n < expected.pixels.length; n += 5) {
      const [x, y, r, g, b] = expected.pixels.slice(n, n + 5),
        i = (y * expected.width + x) * 3;
      difference +=
        Math.abs(frame[i] - r) + Math.abs(frame[i + 1] - g) + Math.abs(frame[i + 2] - b);
      count += 3;
    }
    expect(difference / count).toBeLessThan(20);
  });
