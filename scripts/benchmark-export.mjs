import { chromium, expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

// Optional release check: generated local media only; no input or output is uploaded.
const seconds = Number(process.argv[2] ?? 60);
if (!Number.isInteger(seconds) || seconds < 3 || seconds > 599)
  throw new Error('Choose 3–599 seconds.');
const work = await mkdtemp(path.join(os.tmpdir(), 'chordcut-export-bench-'));
const source = path.join(work, 'generated.mp4'),
  output = path.join(work, 'edited.webm');
execFileSync(
  'ffmpeg',
  [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=s=640x360:r=24:d=${seconds}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=44100:duration=${seconds}`,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '30',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-b:a',
    '64000',
    '-ar',
    '44100',
    '-y',
    source,
  ],
  { timeout: 120_000 },
);
const preview = spawn('npm', ['run', 'preview', '--', '--port', '4174'], {
  stdio: 'ignore',
  detached: true,
});
let browser,
  server,
  timer,
  peak = 0,
  samples = 0;
function rss(root) {
  // PPid captures children created by any Chromium thread. Reading only the
  // main thread's /proc/.../children misses renderer and utility processes.
  try {
    const rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/).map(Number));
    const descendants = new Set([root]);
    for (let changed = true; changed;) {
      changed = false;
      for (const [pid, parent] of rows) {
        if (descendants.has(parent) && !descendants.has(pid)) {
          descendants.add(pid);
          changed = true;
        }
      }
    }
    return rows.reduce((sum, [pid, , kb]) => sum + (descendants.has(pid) ? kb * 1024 : 0), 0);
  } catch {
    return 0; // Linux process RSS is optional evidence, not a cross-device memory claim.
  }
}
try {
  await expect
    .poll(
      async () =>
        fetch('http://127.0.0.1:4174')
          .then((r) => r.ok)
          .catch(() => false),
      { timeout: 30_000 },
    )
    .toBe(true);
  server = await chromium.launchServer({ headless: true, args: ['--no-sandbox'] });
  browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext({ acceptDownloads: true }),
    page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on('dialog', (d) => d.accept());
  const egress = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4174'))
      egress.push(r.url());
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    indexedDB.open = () => {
      throw new Error('Application databases are prohibited');
    };
  });
  await page.goto('http://127.0.0.1:4174');
  // This benchmark measures source-only export without the default intro.
  await page.getByRole('tab', { name: 'Style', exact: true }).click();
  await page.getByLabel('Add 3-second intro', { exact: true }).uncheck();
  await page.getByRole('tab', { name: 'Lyrics & chords', exact: true }).click();
  const inspectStart = Date.now();
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible({ timeout: 120_000 });
  const inspectMs = Date.now() - inspectStart;
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const manifest = path.join(work, 'project.json');
  await (await save).saveAs(manifest);
  const project = JSON.parse(await readFile(manifest, 'utf8'));
  const cut = seconds / 3;
  project.clips = [
    { id: 'bench-last', start: 2 * cut, end: seconds },
    { id: 'bench-first', start: 0, end: cut },
    { id: 'bench-middle', start: cut, end: 2 * cut },
  ];
  project.audio = { muted: false, volume: 0.6, fadeIn: 2, fadeOut: 2 };
  project.exportQuality = 'small';
  await writeFile(manifest, JSON.stringify(project));
  await page.getByTestId('project-input').setInputFiles(manifest);
  await page.getByTestId('video-input').setInputFiles(source);
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible({
    timeout: 120_000,
  });
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
  const baseline = rss(server.process().pid);
  timer = setInterval(() => {
    peak = Math.max(peak, rss(server.process().pid));
    samples++;
  }, 250);
  await context.setOffline(true);
  const started = Date.now(),
    download = page.waitForEvent('download', { timeout: 20 * 60_000 });
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await (await download).saveAs(output);
  const exportMs = Date.now() - started;
  clearInterval(timer);
  timer = undefined;
  const metadata = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
      { encoding: 'utf8' },
    ),
  );
  const video = metadata.streams.find((s) => s.codec_type === 'video'),
    audio = metadata.streams.find((s) => s.codec_type === 'audio');
  if (
    video.width !== 1280 ||
    video.height !== 720 ||
    audio.sample_rate !== '48000' ||
    Math.abs(Number(metadata.format.duration) - seconds) > 0.05
  )
    throw new Error('Export metadata is outside tolerance');
  const endpoints = {};
  for (const stream of ['v:0', 'a:0']) {
    const packets = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          stream,
          '-show_packets',
          '-show_entries',
          'packet=pts_time,duration_time',
          '-of',
          'json',
          output,
        ],
        { encoding: 'utf8', maxBuffer: 32 * 1024 ** 2 },
      ),
    ).packets;
    endpoints[stream] = Math.max(
      ...packets.map((p) => Number(p.pts_time) + Number(p.duration_time ?? 0)),
    );
  }
  const drift = Math.abs(endpoints['v:0'] - endpoints['a:0']);
  if (drift > 0.05) throw new Error('Audio/video endpoint drift exceeds 50 ms');
  const report = {
    kind: 'generated-export-resource-check',
    seconds,
    source: {
      generated: true,
      video: 'H.264 640×360 24 fps',
      audio: 'AAC mono 44.1 kHz',
      bytes: (await stat(source)).size,
    },
    edits: 'reordered thirds; 0.6 gain; two-second output fades',
    output: {
      video: video.codec_name,
      audio: audio.codec_name,
      width: video.width,
      height: video.height,
      sampleRate: audio.sample_rate,
      bytes: (await stat(output)).size,
      duration: Number(metadata.format.duration),
      endpointDriftMs: drift * 1000,
    },
    timing: { inspectMs, exportMs },
    memory: {
      baselineProcessRssMiB: baseline ? baseline / 1024 ** 2 : null,
      peakProcessRssMiB: peak ? peak / 1024 ** 2 : null,
      samples,
      method:
        'sum of Linux browser-process-tree RSS sampled every 250 ms; includes shared pages more than once; GPU memory and other devices are not measured',
    },
    environment: { node: process.version, browser: browser.version(), platform: os.platform() },
    buildIndexSha256: createHash('sha256')
      .update(await readFile('dist/index.html'))
      .digest('hex'),
    unexpectedExternalRequests: egress.length,
    limitations:
      'Generated moving pattern, one cloud Linux Chromium configuration; not a real singing/creator or cross-device benchmark.',
  };
  if (egress.length) throw new Error('Unexpected external requests');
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
