import { useSourceOnly } from './source-only';
import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

test('untrusted lyric markup stays text; unknown versions preserve the project', async ({
  page,
}, info) => {
  const egress: string[] = [];
  page.context().on('request', (r) => {
    if (
      r.method() !== 'GET' ||
      (r.url().startsWith('http') && !r.url().startsWith('http://127.0.0.1:4173'))
    )
      egress.push(r.method() + ' ' + r.url());
  });
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new Error('No application database');
    };
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  });
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const text =
    '[C]<img src="https://example.invalid/leak" onerror="window.pwned=true">\n[G]<script>window.pwned=true</script>';
  await page.getByLabel('Lyrics with chords').fill(text);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.locator('img[src*="example.invalid"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { pwned?: boolean }).pwned)).toBeUndefined();
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const file = info.outputPath('safe.json');
  await (await save).saveAs(file);
  const project = JSON.parse(await readFile(file, 'utf8'));
  expect(project.lyrics).toBe(text);
  project.version = 999;
  await writeFile(file, JSON.stringify(project));
  await page.getByTestId('project-input').setInputFiles(file);
  await expect(page.getByText('Cannot open project:', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(text);
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('source');
  expect(egress).toEqual([]);
});

test('all worker shell assets are cached before offline use with no timing-model assets', async ({
  page,
}) => {
  await page.goto('/');
  await useSourceOnly(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const manifest = await (await page.request.get('/asset-manifest.json')).json();
  expect(manifest.runtime).toBeUndefined();
  expect(
    manifest.shell.some((url: string) => /align\.worker|transformers|onnx|\/runtime\//i.test(url)),
  ).toBe(false);
  const names = await page.evaluate(() => caches.keys());
  expect(names).toContain('chordcut-shell-' + manifest.version);
  expect(names).not.toContain('transformers-cache');
  expect(names).not.toContain('chordcut-runtime-v1');
  await page.context().setOffline(true);
  const checks = await page.evaluate(
    async (urls: string[]) => Promise.all(urls.map(async (url) => (await fetch(url)).ok)),
    manifest.shell,
  );
  expect(checks.every(Boolean)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Make every chord count.' })).toBeVisible();
});

test('previously aligned projects retain their times and export after manual correction offline', async ({
  page,
}, info) => {
  const unexpected: string[] = [];
  page.context().on('request', (request) => {
    if (
      request.method() !== 'GET' ||
      (request.url().startsWith('http') &&
        new URL(request.url()).origin !== 'http://127.0.0.1:4173')
    )
      unexpected.push(request.url());
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new Error('No application database');
    };
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  });
  await page.goto('/');
  await useSourceOnly(page);
  await expect(page.getByRole('button', { name: 'Auto-sync', exact: true })).toHaveCount(0);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const sheet =
    'C       G\nFirst supplied line\nAm      Em\nSecond supplied line\nF       C\nThird supplied line\nDm      G\nFourth supplied line';
  await page.getByLabel('Lyrics with chords').fill(sheet);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  const save = async (name: string) => {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const file = info.outputPath(name);
    await (await event).saveAs(file);
    return { file, project: JSON.parse(await readFile(file, 'utf8')) };
  };
  const legacy = await save('previously-aligned.json');
  expect(legacy.project.cues).toHaveLength(2);
  for (const cue of legacy.project.cues) {
    cue.timing = 'aligned';
    cue.confidence = 0.9;
  }
  await writeFile(legacy.file, JSON.stringify(legacy.project));
  await page.getByTestId('project-input').setInputFiles(legacy.file);
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  expect((await save('reopened.json')).project.cues).toEqual(legacy.project.cues);
  await page.locator('.cue-card summary').first().click();
  const boundary = legacy.project.source.duration * 0.4;
  await page.getByLabel('Subtitle 1 end', { exact: true }).fill(String(boundary));
  await page.getByLabel('Subtitle 1 end', { exact: true }).press('Tab');
  const edited = (await save('manually-corrected.json')).project;
  expect(edited.lyrics).toBe(sheet);
  expect(edited.cues.map((cue: { text: string }) => cue.text)).toEqual(
    legacy.project.cues.map((cue: { text: string }) => cue.text),
  );
  expect(edited.cues[0].end).toBeCloseTo(boundary);
  expect(edited.cues[1].start).toBeCloseTo(boundary);
  expect(edited.cues.every((cue: { timing: string }) => cue.timing === 'manual')).toBe(true);
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Clear timing downloads', exact: true }),
  ).toHaveCount(0);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await page.context().setOffline(true);
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  expect(await (await exported).failure()).toBeNull();
  expect(unexpected).toEqual([]);
});
