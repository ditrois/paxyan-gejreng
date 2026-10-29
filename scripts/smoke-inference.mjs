import { chromium, expect } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { referenceSchema, scoreTiming } from './timing-score.ts';

// Explicit optional local inference check. Supply rights-cleared media and lyrics.
// No media/text/project is sent to a service. Model downloads are public GETs.
const [media, lyricsFile, referenceFile] = process.argv.slice(2);
if (!media || !lyricsFile)
  throw new Error('Usage: node scripts/smoke-inference.mjs MEDIA LYRICS.txt [REFERENCE.json]');
const lyrics = await readFile(lyricsFile, 'utf8');
const referenceBytes = referenceFile ? await readFile(referenceFile) : null;
const reference = referenceFile ? referenceSchema.parse(JSON.parse(referenceBytes)) : null;
const work = await mkdtemp(path.join(os.tmpdir(), 'chordcut-inference-'));
const preview = spawn('npm', ['run', 'preview', '--', '--port', '4175'], {
  stdio: 'ignore',
  detached: true,
});
let browser,
  server,
  timer,
  peak = 0;
function rss(root) {
  const rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const descendants = new Set([root]);
  for (let changed = true; changed;) {
    changed = false;
    for (const [pid, parent] of rows)
      if (descendants.has(parent) && !descendants.has(pid)) {
        descendants.add(pid);
        changed = true;
      }
  }
  return rows.reduce((sum, [pid, , kb]) => sum + (descendants.has(pid) ? kb * 1024 : 0), 0);
}
try {
  await expect
    .poll(
      () =>
        fetch('http://127.0.0.1:4175')
          .then((r) => r.ok)
          .catch(() => false),
      { timeout: 30000 },
    )
    .toBe(true);
  server = await chromium.launchServer({ headless: true, args: ['--no-sandbox'] });
  browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext({ acceptDownloads: true }),
    page = await context.newPage();
  let nonGet = 0,
    externalRequests = 0;
  const hosts = new Set();
  context.on('request', (r) => {
    if (r.method() !== 'GET') nonGet++;
    if (r.url().startsWith('http') && !r.url().startsWith('http://127.0.0.1:4175')) {
      externalRequests++;
      hosts.add(new URL(r.url()).hostname); // Never persist signed CDN query strings.
    }
  });
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new Error('No application database');
    };
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('http://127.0.0.1:4175');
  await page.getByLabel('Subtitle format', { exact: true }).selectOption('chords');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.getByTestId('video-input').setInputFiles(path.resolve(media));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
  await page.getByLabel('Lyrics with chords').fill(lyrics);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  const rounds = [];
  for (const offline of [false, true]) {
    if (offline) {
      await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
      await context.setOffline(true);
      await page.reload();
      await page.getByTestId('video-input').setInputFiles(path.resolve(media));
      await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
    }
    const requestsBefore = externalRequests;
    peak = rss(server.process().pid);
    timer = setInterval(() => {
      peak = Math.max(peak, rss(server.process().pid));
    }, 250);
    const started = Date.now();
    await page.getByRole('button', { name: 'Auto-sync', exact: true }).click();
    await page.getByRole('button', { name: 'Start local sync', exact: true }).click();
    const success = page.getByText(/Matched \d+\/\d+ lines\./),
      failure = page.getByRole('alert');
    await expect(success.or(failure)).toBeVisible({ timeout: 180000 });
    if (await failure.isVisible())
      throw new Error(
        (await failure.innerText()).replace(/https?:\/\/\S+/g, '[download URL]').slice(0, 500),
      );
    const elapsedMs = Date.now() - started;
    clearInterval(timer);
    timer = undefined;
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const file = path.join(work, `round-${offline}.json`);
    await (await event).saveAs(file);
    const project = JSON.parse(await readFile(file, 'utf8'));
    if (
      project.lyrics !== lyrics ||
      !project.cues.length ||
      (!reference && !project.cues.every((c) => c.timing === 'aligned'))
    )
      throw new Error(
        'Supplied example needs manual review; inspect timing before recording success.',
      );
    rounds.push({
      offline,
      elapsedMs,
      matched: project.cues.filter((c) => c.timing === 'aligned').length,
      lines: project.cues.length,
      externalRequests: externalRequests - requestsBefore,
      peakProcessRssMiB: peak / 1024 ** 2,
      ...(reference ? { timing: scoreTiming(reference, project) } : {}),
    });
  }
  if (nonGet || rounds[1].externalRequests)
    throw new Error('Unexpected egress during local/offline inference');
  const cached = await page.evaluate(async () => {
    const cache = await caches.open('transformers-cache');
    let bytes = 0;
    const requests = await cache.keys();
    for (const request of requests)
      bytes += (await (await cache.match(request)).arrayBuffer()).byteLength;
    return { files: requests.length, bytes };
  });
  const build = JSON.parse(await readFile('dist/asset-manifest.json', 'utf8'));
  const capabilities = await page.evaluate(async () => ({
    webGPUApi: !!navigator.gpu,
    aac48kMono:
      typeof AudioEncoder !== 'undefined' &&
      (
        await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          sampleRate: 48000,
          numberOfChannels: 1,
          bitrate: 128000,
        })
      ).supported,
    opus48kMono:
      typeof AudioEncoder !== 'undefined' &&
      (
        await AudioEncoder.isConfigSupported({
          codec: 'opus',
          sampleRate: 48000,
          numberOfChannels: 1,
          bitrate: 128000,
        })
      ).supported,
  }));
  const report = {
    buildVersion: build.version,
    buildIndexSha256: createHash('sha256')
      .update(await readFile('dist/index.html'))
      .digest('hex'),
    runtimeDigest: build.runtime.digest,
    runtimeModuleDigest: build.runtime.module.digest,
    capabilities,
    kind: reference ? 'annotated-local-inference-benchmark' : 'local-inference-functional-smoke',
    ...(referenceBytes
      ? { referenceSha256: createHash('sha256').update(referenceBytes).digest('hex') }
      : {}),
    model: 'Xenova/whisper-tiny',
    revision: '5332fcc35e32a33b86612b9a57a89be7906102b1',
    dtype: 'q8',
    backend: 'single-thread WASM',
    runtime: '1.31.0-dev.20260914-8d85527a0',
    transformers: '4.3.2',
    browser: browser.version(),
    platform: os.platform(),
    rounds,
    cachedModel: cached,
    nonGetRequests: nonGet,
    staticDownloadHosts: [...hosts].sort(),
    memoryMethod:
      'sum of browser process-tree RSS at 250 ms, may double-count shared pages; excludes GPU memory',
    limitations: reference
      ? 'One human-annotated case on this browser/device; not corpus acceptance or creator feedback. Unmatched boundaries count against the candidate target. Source project snapshots stay in this local report directory.'
      : 'Functional supplied spoken-example check; not a singing boundary-accuracy, physical GPU or creator-pilot benchmark.',
  };
  await writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2));
  process.stdout.write(
    JSON.stringify({ report: path.join(work, 'report.json'), ...report }, null, 2) + '\n',
  );
} finally {
  if (timer) clearInterval(timer);
  await browser?.close();
  await server?.close();
  try {
    process.kill(-preview.pid, 'SIGTERM');
  } catch {}
}
