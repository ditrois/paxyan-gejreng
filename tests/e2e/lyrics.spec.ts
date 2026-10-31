import { useSourceOnly } from './source-only';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { parseLyrics } from '../../src/lib/lyrics';
import { splitCue } from '../../src/lib/timing';

const source = path.resolve('tests/fixtures/source.webm');
const raw =
  'C                 G\nFirst words\nAm                Em\nNext words\nF                 C\nThird words\nDm                G\nLast words';
async function save(page: Page, filename: string) {
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await (await event).saveAs(filename);
  return JSON.parse(await readFile(filename, 'utf8'));
}
async function oldProject(page: Page, filename: string) {
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const old = await save(page, filename);
  old.subtitleMode = 'chords';
  old.lyrics = raw;
  old.cues = parseLyrics(raw, old.source.duration).cues;
  old.cues.forEach((c: { timing: string }) => {
    c.timing = 'manual';
  });
  return old;
}

test('original spacing survives direct apply, JSON, recovery and reopen without conversion UI', async ({
  page,
}, info) => {
  const input =
    'Intro : A F#m C#m D A\nD                             Bm\n  Keep every word  \n                                F#m\nAnd every space\n\nReff\nA' +
    ' '.repeat(100) +
    'F#m\nSing this line\nA\tF#m\nKembali ke reff\n';
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await useSourceOnly(page);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  const text = page.getByLabel('Lyrics with chords');
  await text.fill(input);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Review lyric import', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByLabel('Subtitle format', { exact: true })).toHaveCount(0);
  await expect(text).toHaveValue(input);
  const file = info.outputPath('plain.json');
  const project = await save(page, file);
  expect(project.lyrics).toBe(input);
  expect(project.cues.every((c: { chords: unknown[] }) => !c.chords.length)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await expect(text).toHaveValue(input);
  await page.getByTestId('project-input').setInputFiles(file);
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await expect(text).toHaveValue(input);
});

test('old project JSON opens as one subtitle track and retains its original backup', async ({
  page,
}, info) => {
  page.on('dialog', (d) => d.accept());
  const old = await oldProject(page, info.outputPath('base.json'));
  await page.getByTestId('project-input').setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await expect(page.locator('.cue-card')).toHaveCount(2);
  await expect(page.getByLabel('Subtitle format', { exact: true })).toHaveCount(0);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Subtitle timing', exact: true }).click();
  await expect(page.locator('.timing-cue')).toHaveCount(2);
  await expect(page.locator('.timing-chord-lane')).toHaveCount(0);
  await expect(page.getByText('CHORDS', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Lyrics & chord timing', exact: true }),
  ).toHaveCount(0);
  const migrated = await save(page, info.outputPath('migrated.json'));
  expect(migrated.subtitleMode).toBe('text');
  expect(JSON.parse(migrated.originalProject)).toEqual(old);
  expect(migrated.cues.every((c: { chords: unknown[] }) => !c.chords.length)).toBe(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original project backup', exact: true }).click();
  const original = info.outputPath('original.json');
  await (await event).saveAs(original);
  expect(JSON.parse(await readFile(original, 'utf8'))).toEqual(old);
  await page.screenshot({ path: info.outputPath('migrated-single-track.png'), fullPage: true });
});

test('old OPFS recovery migrates automatically once with no separate chord UI', async ({
  page,
}, info) => {
  const old = await oldProject(page, info.outputPath('recovery-base.json'));
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async (raw) => {
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle('recovery.json', { create: true });
    const writer = await file.createWritable();
    await writer.write(raw);
    await writer.close();
  }, JSON.stringify(old));
  await page.reload();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(raw);
  await expect(page.locator('.cue-card')).toHaveCount(2);
  await expect(page.getByLabel('Subtitle format', { exact: true })).toHaveCount(0);
  const first = await save(page, info.outputPath('first.json'));
  expect(JSON.parse(first.originalProject)).toEqual(old);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  const second = await save(page, info.outputPath('second.json'));
  expect(second.originalProject).toBe(first.originalProject);
  expect(second.cues).toEqual(first.cues);
});

test('old single-pair text recovery becomes two pairs without losing its original sheet', async ({
  page,
}, info) => {
  page.on('dialog', (d) => d.accept());
  const original = await oldProject(page, info.outputPath('single-pair-base.json'));
  const pairs = [
    'C                 G\nFirst words',
    'Am                Em\nNext words',
    'F                 C\nThird words',
    'Dm                G\nLast words',
  ];
  original.subtitleMode = 'text';
  original.lyrics = pairs.join('\n\n');
  original.cues = pairs.map((text, i) => ({
    ...original.cues[i],
    text,
    textBlock: true,
    chords: [],
    timing: 'estimate',
  }));
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async (raw) => {
    const root = await navigator.storage.getDirectory();
    const f = await root.getFileHandle('recovery.json', { create: true });
    const w = await f.createWritable();
    await w.write(raw);
    await w.close();
  }, JSON.stringify(original));
  await page.reload();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(original.lyrics);
  await expect(page.locator('.cue-card')).toHaveCount(2);
  const next = await save(page, info.outputPath('two-pair.json'));
  expect(next.cues.map((c: { text: string }) => c.text)).toEqual([
    pairs.slice(0, 2).join('\n'),
    pairs.slice(2).join('\n'),
  ]);
  expect(JSON.parse(next.originalProject)).toEqual(original);
  // Explicitly splitting a corrected block remains a user edit on next open.
  next.cues = [
    ...splitCue(next.cues[0], (next.cues[0].start + next.cues[0].end) / 2)!,
    next.cues[1],
  ];
  await page.getByTestId('project-input').setInputFiles({
    name: 'split.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(next)),
  });
  await expect(page.getByText('Project opened.', { exact: false })).toBeVisible();
  await expect(page.locator('.cue-card')).toHaveCount(3);
});

test('wide text warns and fonts remain available for offline export', async ({ page, context }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  );
  await page.goto('/');
  await useSourceOnly(page);
  await page
    .getByTestId('video-input')
    .setInputFiles(path.resolve('tests/fixtures/source-rotated.mp4'));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill('kata '.repeat(600));
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'very wide' })).toBeVisible();
  expect(
    await page.evaluate(async () => (await (await caches.open('chordcut-fonts-v1')).keys()).length),
  ).toBe(4);
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  await context.setOffline(true);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  expect(await (await event).failure()).toBeNull();
});
