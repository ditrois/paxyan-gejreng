import { expect, test, type Page, type Locator } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const fixture = path.resolve('tests/fixtures/source.webm');
async function openTiming(
  page: Page,
  text = 'C G\nFirst words\nAm Em\nMore words\n\nF C\nSecond block\nDm G\nNext words\n\nAm Em\nLast words\nF C\nFinal words',
) {
  await page.goto('/');
  await page.getByTestId('video-input').setInputFiles(fixture);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill(text);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Subtitle timing', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Source timing timeline' })).toBeVisible();
}
async function seek(page: Page, at: number) {
  await page.getByLabel('Playhead', { exact: true }).evaluate((node, time) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      node,
      String(time),
    );
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, at);
  await expect
    .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeCloseTo(at, 2);
  await page.waitForTimeout(80);
}
async function dragSeconds(
  page: Page,
  target: Locator,
  seconds: number,
  cancel: boolean | 'undo' = false,
) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const width = (await page.locator('.timing-content').boundingBox())!.width;
  const length = Number(await page.getByLabel('Playhead', { exact: true }).getAttribute('max'));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (seconds * width) / length, y, { steps: 12 });
  if (cancel) await page.keyboard.press(cancel === 'undo' ? 'Control+z' : 'Escape');
  await page.mouse.up();
}
async function save(page: Page, file: string) {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await (await event).saveAs(file);
  return JSON.parse(await readFile(file, 'utf8'));
}

test('a complete subtitle moves and resizes as one undoable block', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openTiming(page);
  const body = page.getByRole('button', { name: 'Move subtitle 1', exact: true });
  await dragSeconds(page, body, 0.4);
  await expect(page.getByLabel('Subtitle 1 start', { exact: true })).toHaveValue('0.4');
  await page.getByRole('button', { name: 'Undo timing edit', exact: true }).click();
  await expect(page.getByLabel('Subtitle 1 start', { exact: true })).toHaveValue('0');
  await page.getByRole('button', { name: 'Redo timing edit', exact: true }).click();
  await dragSeconds(page, body, 0.5, true);
  await expect(page.getByLabel('Subtitle 1 start', { exact: true })).toHaveValue('0.4');
  const end = Number(await page.getByLabel('Subtitle 1 end', { exact: true }).inputValue());
  await dragSeconds(
    page,
    page.getByRole('button', { name: 'Resize subtitle 1 end', exact: true }),
    0.2,
  );
  expect(Number(await page.getByLabel('Subtitle 1 end', { exact: true }).inputValue())).toBeCloseTo(
    end + 0.2,
    2,
  );
  await expect(page.locator('.timing-chord-lane')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Lyrics & chord timing', exact: true }),
  ).toHaveCount(0);
  const before = await save(page, info.outputPath('block-timing.json'));
  expect(before.cues.every((c: { chords: unknown[] }) => !c.chords.length)).toBe(true);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByTestId('video-input').setInputFiles(fixture);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  expect((await save(page, info.outputPath('recovered.json'))).cues).toEqual(before.cues);
});

test('subtitle split/merge and timing retain complete pairs across repeated clips', async ({
  page,
}, info) => {
  page.on('dialog', (d) => d.accept());
  await openTiming(page);
  await seek(page, 0.9);
  await page.getByRole('button', { name: 'Split subtitle', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(4);
  await page.getByRole('button', { name: 'Move subtitle 1', exact: true }).click();
  await page.getByRole('button', { name: 'Merge next', exact: true }).click();
  await expect(page.locator('.cue-card')).toHaveCount(3);
  await expect(page.getByLabel('Subtitle 1 text', { exact: true })).toHaveValue(
    'C G\nFirst words\nAm Em\nMore words',
  );
  await seek(page, 0.3);
  await page.getByRole('button', { name: 'Tap next subtitle (T)', exact: true }).click();
  const snapshot = await save(page, info.outputPath('timed.json'));
  expect(snapshot.cues[0].start).toBeCloseTo(0.3, 2);
  snapshot.clips = [
    { id: 'trim', start: 2, end: 4 },
    { id: 'repeat', start: 2, end: 4 },
  ];
  const filename = info.outputPath('repeated.json');
  await writeFile(filename, JSON.stringify(snapshot));
  await page.getByTestId('project-input').setInputFiles(filename);
  await page.getByTestId('video-input').setInputFiles(fixture);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await seek(page, 0.5);
  await page.getByRole('button', { name: 'Edited clips', exact: true }).click();
  await expect(page.getByLabel('Playhead', { exact: true })).toHaveAttribute('max', '4');
  const restored = await save(page, info.outputPath('restored.json'));
  expect(restored.cues).toEqual(snapshot.cues);
  expect(restored.clips).toEqual(snapshot.clips);
});

test('continuous field typing still autosaves and undoes as one edit', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.storage.getDirectory.bind(navigator.storage);
    let first = true;
    navigator.storage.getDirectory = async () => {
      if (first) {
        first = false;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      return original();
    };
  });
  await page.goto('/');
  const name = page.getByLabel('Project name', { exact: true });
  await name.fill('A new session');
  await name.pressSequentially(' with more words');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveValue('Untitled session');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(name).toHaveValue('A new session with more words');
});

test('an older queued write never marks a newer revision saved', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const host = window as unknown as {
      writeBlocked?: boolean;
      releaseWrite?: () => Promise<void>;
    };
    const original = FileSystemWritableFileStream.prototype.write;
    FileSystemWritableFileStream.prototype.write = function (data) {
      if (
        !host.writeBlocked &&
        typeof data === 'string' &&
        data.includes('"name":"Revision one"')
      ) {
        host.writeBlocked = true;
        return new Promise<void>((resolve) => {
          host.releaseWrite = async () => {
            await original.call(this, data);
            resolve();
          };
        });
      }
      return original.call(this, data);
    };
  });
  await page.getByLabel('Project name', { exact: true }).fill('Revision one');
  await page.waitForFunction(() => (window as unknown as { writeBlocked?: boolean }).writeBlocked);
  await page.getByLabel('Project name', { exact: true }).fill('Revision two');
  await page.evaluate(() =>
    (window as unknown as { releaseWrite: () => Promise<void> }).releaseWrite(),
  );
  await page.waitForTimeout(150);
  await expect(page.locator('.save-status')).toHaveText('Saving locally…');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Revision two');
});

test('dragged cue timing is used by the real offline export renderer', async ({
  page,
  context,
}, testInfo) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openTiming(page, '[C]Hello [G]world');
  await dragSeconds(page, page.getByRole('button', { name: 'Move subtitle 1', exact: true }), 0.2);
  await expect(page.locator('.cue-summary b')).toHaveText('Review');
  await page.getByLabel('Subtitle 1 end', { exact: true }).fill('4');
  await page.getByLabel('Subtitle 1 end', { exact: true }).press('Tab');
  await dragSeconds(page, page.getByRole('button', { name: 'Move subtitle 1', exact: true }), 0.5);
  await expect(page.getByLabel('Subtitle 1 start', { exact: true })).toHaveValue('0.5');
  await seek(page, 1);
  const expected = await page.locator('.video-stage canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels: number[] = [];
    const box: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 100) box.push(i / 4);
      if (data[i] > 180 && data[i + 1] > 180 && data[i + 2] > 90 && data[i + 3] > 100)
        pixels.push(i / 4);
    }
    return { pixels, box, width: canvas.width };
  });
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  const output = testInfo.outputPath('timed.webm');
  await (await event).saveAs(output);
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
  let intersection = 0;
  let union = mask.size;
  for (const index of expected.box) {
    const n = index * 3;
    if (frame[n] > 180 && frame[n + 1] > 180 && frame[n + 2] > 90) {
      if (mask.has(index)) intersection++;
      else union++;
    }
  }
  expect(intersection / union).toBeGreaterThan(0.8);
  const manifest = await save(page, testInfo.outputPath('timed-export.json'));
  expect(manifest.cues[0].start).toBe(0.5);
  expect(manifest.cues[0].end).toBe(4.5);
});
