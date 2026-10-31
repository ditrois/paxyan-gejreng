import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { build } from 'vite';

test('waiting shell updates and rollback preserve edits and recover the saved project', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'chordcut-shell-update-'));
  const previousPublic = path.join(temporary, 'public');
  const previousDist = path.join(temporary, 'previous');
  const nextDist = path.resolve('dist');
  await cp(path.resolve('public'), previousPublic, { recursive: true });
  await rm(path.join(previousPublic, 'release.json'));
  // Build both artifacts through the real production plugins. The earlier
  // artifact lacks the newly published release record; no SW code is mocked.
  await build({
    publicDir: previousPublic,
    build: { outDir: previousDist, emptyOutDir: true },
    logLevel: 'silent',
  });
  const previous = JSON.parse(
    await readFile(path.join(previousDist, 'asset-manifest.json'), 'utf8'),
  );
  const next = JSON.parse(await readFile(path.join(nextDist, 'asset-manifest.json'), 'utf8'));
  expect(previous.version).not.toBe(next.version);
  let directory = previousDist;
  let probeReferrer: string | undefined | null = null;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      // Native static hosting canonicalizes /index.html to /. Cache.addAll
      // follows that redirect; navigation responses must not retain its flag.
      if (url.pathname === '/index.html') {
        response.writeHead(301, { Location: '/', 'Cache-Control': 'no-store' }).end();
        return;
      }
      if (url.searchParams.has('policy-probe')) probeReferrer = request.headers.referer;
      const file = path.resolve(
        directory,
        '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)),
      );
      if (!file.startsWith(directory + path.sep)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(file);
      const mime: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.json': 'application/json',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain',
      };
      response.writeHead(200, {
        'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Local static fixture did not start.');
  const origin = `http://127.0.0.1:${address.port}`;
  const context = page.context();
  await context.addInitScript(() => {
    indexedDB.open = () => {
      throw new Error('No application database');
    };
  });
  let current = page;
  const warm = async () =>
    current.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          }),
        );
    });
  const update = async () => {
    await current.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    await expect
      .poll(() =>
        current.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
      )
      .toBe(true);
  };
  const releaseAvailable = () =>
    current.evaluate(() =>
      fetch('/release.json')
        .then((r) => r.ok)
        .catch(() => false),
    );
  const reopenOffline = async () => {
    await current.close();
    current = await context.newPage();
    await context.setOffline(true);
    await current.goto(origin);
    await warm();
    const redirected = await current.evaluate(async () => {
      const name = (await caches.keys()).find((n) => n.startsWith('chordcut-shell-'))!;
      return (await (await caches.open(name)).match('/index.html'))!.redirected;
    });
    expect(redirected).toBe(true);
    await expect(current.getByLabel('Lyrics with chords')).toHaveValue(
      '[G]Saved across shell updates',
    );
  };
  try {
    await current.goto(origin);
    await warm();
    await current.reload();
    await expect(current.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
    await expect(current.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
    await current.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.inlinePolicyProbe = true';
      document.head.append(script);
    });
    expect(
      await current.evaluate(
        () => (window as Window & { inlinePolicyProbe?: boolean }).inlinePolicyProbe,
      ),
    ).toBeUndefined();
    await current.evaluate(() => fetch('/favicon.svg?policy-probe=1'));
    expect(probeReferrer).toBeUndefined();
    await current
      .getByTestId('video-input')
      .setInputFiles(path.resolve('tests/fixtures/source.webm'));
    await expect(current.getByText('Video opened.', { exact: false })).toBeVisible();
    await current.getByLabel('Lyrics with chords').fill('[C]Committed original words');
    await current.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
    await expect(current.getByText('Saved on this device', { exact: true })).toBeVisible();
    await current.getByLabel('Lyrics with chords').fill('[G]Saved across shell updates');
    await current.evaluate(async () => {
      for (const name of ['transformers-cache', 'chordcut-runtime-v1'])
        await (await caches.open(name)).put('/legacy-timing-download', new Response('old model'));
    });
    directory = nextDist;
    await update();
    expect(await current.evaluate(() => caches.keys())).toContain('transformers-cache');
    await expect(current.getByLabel('Lyrics with chords')).toHaveValue(
      '[G]Saved across shell updates',
    );
    await context.setOffline(true);
    expect(await releaseAvailable()).toBe(false); // The active earlier SW still owns requests.
    await context.setOffline(false);
    await current.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
    await expect(current.getByText('Saved on this device', { exact: true })).toBeVisible();
    await reopenOffline();
    await expect.poll(releaseAvailable).toBe(true);
    const activatedCaches = await current.evaluate(() => caches.keys());
    expect(activatedCaches).not.toContain('transformers-cache');
    expect(activatedCaches).not.toContain('chordcut-runtime-v1');
    await context.setOffline(false);
    directory = previousDist;
    await update();
    await expect(current.getByLabel('Lyrics with chords')).toHaveValue(
      '[G]Saved across shell updates',
    );
    await reopenOffline();
    await expect.poll(releaseAvailable).toBe(false);
    const names = await current.evaluate(() => caches.keys());
    expect(names).toContain('chordcut-shell-' + previous.version);
    expect(names).toContain('chordcut-shell-' + next.version);
  } finally {
    await current.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(temporary, { recursive: true, force: true });
  }
});
