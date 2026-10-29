import { useChordEvents } from './legacy-subtitles';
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
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const text =
    '[C]<img src="https://example.invalid/leak" onerror="window.pwned=true">\n[G]<script>window.pwned=true</script>';
  await useChordEvents(page);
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
  await page.getByRole('button', { name: 'Clear timing downloads', exact: true }).click();
  // Cancel keeps any warmed model/runtime assets and editing data unchanged.
  await expect(page.getByLabel('Project name')).toHaveValue('source');
  expect(egress).toEqual([]);
});

test('all worker shell assets are cached before offline use without starting model downloads', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const manifest = await (await page.request.get('/asset-manifest.json')).json();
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

test('corrupt timing runtime bytes fail integrity checks and preserve manual editing', async ({
  page,
}) => {
  const external: string[] = [];
  page.context().on('request', (r) => {
    if (r.url().startsWith('http') && !r.url().startsWith('http://127.0.0.1:4173'))
      external.push(r.method());
  });
  await page.route('**/runtime/*.bin', (route) =>
    route.fulfill({ status: 200, contentType: 'application/octet-stream', body: 'corrupt binary' }),
  );
  await page.goto('/');
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Keep my supplied words');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Auto-sync', exact: true }).click();
  await page.getByRole('button', { name: 'Start local sync', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Timing runtime integrity check failed' }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue('[C]Keep my supplied words');
  await expect(page.getByRole('button', { name: 'Auto-sync', exact: true })).toBeEnabled();
  expect(
    await page.evaluate(
      async () => (await (await caches.open('chordcut-runtime-v1')).keys()).length,
    ),
  ).toBe(0);
  expect(external).toEqual([]);
});
