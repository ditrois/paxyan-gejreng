import { useChordEvents } from './legacy-subtitles';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { JobContext } from '../../src/lib/jobs';
import type { Cue } from '../../src/lib/project';

type ProbedWorker = Worker & {
  request?: { kind?: string; context: JobContext; cues?: Cue[] };
  dead?: boolean;
};
type Host = Window & {
  workers: ProbedWorker[];
  holdKind?: string;
  pickerCalls: number;
  releasePicker?: () => Promise<void>;
};
async function probe(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as Host,
      Original = Worker;
    host.workers = [];
    host.pickerCalls = 0;
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
    class Probed extends Original {
      request?: { kind?: string; context: JobContext; cues?: Cue[] };
      dead = false;
      stub: string | undefined;
      constructor(url: string | URL, options?: WorkerOptions) {
        const stub = host.holdKind
          ? URL.createObjectURL(
              new Blob(['self.onmessage = () => {};'], { type: 'text/javascript' }),
            )
          : undefined;
        super(stub ?? url, options);
        this.stub = stub;
        host.workers.push(this);
      }
      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        this.request = message as typeof this.request;
        if (host.holdKind === (this.request?.kind ?? 'align')) return;
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
      terminate() {
        this.dead = true;
        super.terminate();
        if (this.stub) URL.revokeObjectURL(this.stub);
      }
    }
    window.Worker = Probed;
  });
}
async function open(page: Page, file = 'source.webm') {
  await page.goto('/');
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures', file));
  await expect(page.getByText('Video opened.', { exact: false })).toBeVisible();
}
async function exportModal(page: Page) {
  await page.getByRole('button', { name: 'Export video', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('webm');
  await expect(page.getByRole('button', { name: 'Export WEBM', exact: true })).toBeEnabled();
}
test('local projects and finalized exports reopen after reload without source permissions', async ({
  page,
}, info) => {
  page.on('dialog', (d) => d.accept());
  await probe(page);
  await open(page);
  await expect(page.getByRole('img', { name: /Source preview/ })).toHaveCount(3);
  await page.getByLabel('Project name', { exact: true }).fill('Library first');
  await page.getByLabel('Project name', { exact: true }).press('Tab');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await exportModal(page);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await (await event).saveAs(info.outputPath('first.webm'));
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Library second');
  await page.getByLabel('Project name', { exact: true }).press('Tab');
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'On-device library', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Open local project Library first', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open local project Library second', exact: true }),
  ).toBeVisible();
  const output = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download retained export Library first.webm', exact: true })
    .click();
  expect(await (await output).failure()).toBeNull();
  await page.getByRole('button', { name: 'Open local project Library first', exact: true }).click();
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Library first');
  await expect(page.getByRole('button', { name: 'Export video', exact: true })).toBeDisabled();
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'On-device library', exact: true }).click();
  await page
    .getByRole('button', { name: 'Remove local project Library second', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Open local project Library second', exact: true }),
  ).toHaveCount(0);
});

test('stale responses and worker crashes preserve edits, remove scratch output and support retry', async ({
  page,
}, info) => {
  await probe(page);
  await open(page);
  await page.getByLabel('Project name', { exact: true }).fill('PRIVATE PROJECT');
  await page.getByLabel('Project name', { exact: true }).press('Tab');
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]PRIVATE LYRIC');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.evaluate(() => {
    (window as unknown as Host).holdKind = 'export';
  });
  await exportModal(page);
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await page.waitForFunction(() =>
    (window as unknown as Host).workers.some((worker) => worker.request?.kind === 'export'),
  );
  const file = await page.evaluate(async () => {
    const worker = (window as unknown as Host).workers
        .filter((w) => w.request?.kind === 'export')
        .at(-1)!,
      context = worker.request!.context;
    worker.dispatchEvent(
      new MessageEvent('message', {
        data: {
          kind: 'progress',
          context: { ...context, revision: context.revision + 1 },
          stage: 'encode',
          message: 'STALE RESULT',
          progress: 0.9,
        },
      }),
    );
    const name = `chordcut-export-${context.jobId}.webm`,
      root = await navigator.storage.getDirectory(),
      writer = await (await root.getFileHandle(name, { create: true })).createWritable();
    await writer.write('partial');
    await writer.close();
    worker.dispatchEvent(
      new ErrorEvent('error', { message: 'PRIVATE INTERNAL PATH', cancelable: true }),
    );
    return name;
  });
  await expect(page.getByText('STALE RESULT', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Export stopped unexpectedly.' }),
  ).toBeVisible();
  await expect(page.locator('.job-panel')).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(async (name) => {
        try {
          await (await navigator.storage.getDirectory()).getFileHandle(name);
          return true;
        } catch {
          return false;
        }
      }, file),
    )
    .toBe(false);
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('PRIVATE PROJECT');
  await page.evaluate(() => {
    (window as unknown as Host).holdKind = undefined;
  });
  await exportModal(page);
  const output = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  expect(await (await output).failure()).toBeNull();
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  const diagnostic = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download diagnostics', exact: true }).click();
  const destination = info.outputPath('diagnostics.json');
  await (await diagnostic).saveAs(destination);
  const text = await readFile(destination, 'utf8');
  for (const secret of ['PRIVATE PROJECT', 'PRIVATE LYRIC', 'PRIVATE INTERNAL PATH', 'source.webm'])
    expect(text).not.toContain(secret);
  expect(JSON.parse(text).events.some((e: { status: string }) => e.status === 'failed')).toBe(true);
});

test('reload marks a local export interrupted and permits fresh export after source relink', async ({
  page,
}) => {
  page.on('dialog', (d) => d.accept());
  await probe(page);
  await open(page);
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  // Reproduce the durable state left by an ungraceful close. This recovery
  // fixture does not depend on a live worker surviving until navigation.
  const jobId = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const project = JSON.parse(
      await (await (await root.getFileHandle('recovery.json')).getFile()).text(),
    );
    const id = crypto.randomUUID();
    const record = {
      context: {
        jobId: id,
        tabId: sessionStorage.getItem('chordcut-tab'),
        projectId: project.id,
        revision: project.revision,
      },
      kind: 'export',
      stage: 'encode',
      status: 'running',
      format: 'webm',
      started: Date.now() - 1000,
      updated: Date.now(),
    };
    const dir = await root.getDirectoryHandle('jobs', { create: true });
    const writer = await (await dir.getFileHandle(id + '.json', { create: true })).createWritable();
    await writer.write(JSON.stringify(record));
    await writer.close();
    return id;
  });
  await page.evaluate(async (id) => {
    const root = await navigator.storage.getDirectory();
    const writer = await (
      await root.getFileHandle(`chordcut-export-${id}.webm`, { create: true })
    ).createWritable();
    await writer.write('known partial');
    await writer.close();
  }, jobId);
  const blocker = await page.context().newPage();
  await blocker.goto('/');
  await expect(blocker.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
  await blocker.evaluate(() => {
    const host = window as unknown as {
      releaseHeavy?: () => void;
      heavyDone?: Promise<void>;
      holding?: boolean;
    };
    host.heavyDone = navigator.locks.request('chordcut-heavy', async () => {
      host.holding = true;
      await new Promise<void>((resolve) => {
        host.releaseHeavy = resolve;
      });
    });
  });
  await expect
    .poll(() => blocker.evaluate(() => (window as unknown as { holding?: boolean }).holding))
    .toBe(true);
  await page.reload();
  await expect(
    page.getByText('Previous local processing did not resume', { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(async (id) => {
      try {
        await (await navigator.storage.getDirectory()).getFileHandle(`chordcut-export-${id}.webm`);
        return true;
      } catch {
        return false;
      }
    }, jobId),
  ).toBe(true); // Busy cleanup must not remove another active tab's files.
  await blocker.evaluate(async () => {
    const host = window as unknown as { releaseHeavy: () => void; heavyDone: Promise<void> };
    host.releaseHeavy();
    await host.heavyDone;
  });
  await blocker.close();
  await page.reload();
  await expect(
    page.getByText('Previous local processing did not resume', { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(async (id) => {
      try {
        await (await navigator.storage.getDirectory()).getFileHandle(`chordcut-export-${id}.webm`);
        return true;
      } catch {
        return false;
      }
    }, jobId),
  ).toBe(false);
  await expect(page.locator('.job-panel')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async (id) => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('jobs');
        return JSON.parse(await (await (await dir.getFileHandle(id + '.json')).getFile()).text())
          .reported;
      }, jobId),
    )
    .toBe(true);
  await page.reload();
  await expect(page.locator('.app-shell')).toHaveAttribute('aria-busy', 'false');
  await expect(
    page.getByText('Previous local processing did not resume', { exact: false }),
  ).toHaveCount(0);
  await page.getByTestId('video-input').setInputFiles(path.resolve('tests/fixtures/source.webm'));
  await expect(page.getByText('Source video relinked.', { exact: false })).toBeVisible();
  await exportModal(page);
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  expect(await (await event).failure()).toBeNull();
});

test('a double-click during destination selection starts one encoder only', async ({ page }) => {
  await probe(page);
  await open(page);
  await page.evaluate(() => {
    const host = window as unknown as Host;
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: () => {
        host.pickerCalls++;
        return new Promise<FileSystemFileHandle>((resolve) => {
          host.releasePicker = async () =>
            resolve(
              await (
                await navigator.storage.getDirectory()
              ).getFileHandle('double-output.webm', { create: true }),
            );
        });
      },
    });
  });
  await exportModal(page);
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).dblclick();
  expect(await page.evaluate(() => (window as unknown as Host).pickerCalls)).toBe(1);
  await page.evaluate(() => (window as unknown as Host).releasePicker!());
  await expect(
    page.getByText('Video exported to your chosen file.', { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as Host).workers.filter((w) => w.request?.kind === 'export').length,
    ),
  ).toBe(1);
});

test('denied recovery storage still supports a portable JSON backup', async ({ page }, info) => {
  await page.addInitScript(() => {
    navigator.storage.getDirectory = async () => {
      throw new DOMException('Denied', 'NotAllowedError');
    };
  });
  await page.goto('/');
  await page.getByLabel('Project name', { exact: true }).fill('Backup survives');
  await page.getByLabel('Project name', { exact: true }).press('Tab');
  await expect(
    page.getByText('Recovery unavailable — save a JSON backup', { exact: true }),
  ).toBeVisible();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  const file = info.outputPath('backup.json');
  await (await event).saveAs(file);
  expect(JSON.parse(await readFile(file, 'utf8')).name).toBe('Backup survives');
  await page.getByRole('button', { name: 'On-device library', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'On-device storage is unavailable' }),
  ).toBeVisible();
});

test('silent audio returns reviewable local timing without downloading a model', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4173'))
      external.push(r.url());
  });
  await probe(page);
  await open(page, 'source-silent.webm');
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]No voice here');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Auto-sync', exact: true }).click();
  await page.getByRole('button', { name: 'Start local sync', exact: true }).click();
  await expect(page.getByText('No audible audio was detected.', { exact: false })).toBeVisible();
  await expect(page.locator('.cue-summary b')).toHaveText('Review');
  expect(external).toEqual([]);
});

test('storage preflight and stalled workers exit processing without losing edits', async ({
  page,
}) => {
  await probe(page);
  await page.clock.install();
  await open(page);
  await page.evaluate(() => {
    navigator.storage.estimate = async () => ({ quota: 100, usage: 99 });
  });
  await exportModal(page);
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Browser storage is low.' }),
  ).toBeVisible();
  await expect(page.locator('.job-panel')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
  await page.evaluate(() => {
    navigator.storage.estimate = async () => ({ quota: 1024 ** 3, usage: 0 });
    (window as unknown as Host).holdKind = 'export';
  });
  await exportModal(page);
  await page.getByRole('button', { name: 'Export WEBM', exact: true }).click();
  await page.waitForFunction(() =>
    (window as unknown as Host).workers.some((w) => w.request?.kind === 'export'),
  );
  await page.clock.fastForward(124_000);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Local processing stalled.' }),
  ).toBeVisible();
  await expect(page.locator('.job-panel')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export video', exact: true })).toBeEnabled();
});

test('a failed save after corrupt-current recovery preserves the last complete backup', async ({
  page,
}) => {
  page.on('dialog', (d) => d.accept());
  await open(page);
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Preserve my last good snapshot');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible();
  const saved = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const good = await (await (await root.getFileHandle('recovery.json')).getFile()).text();
    for (const [name, text] of [
      ['recovery.previous.json', good],
      ['recovery.json', '{broken'],
    ]) {
      const writer = await (await root.getFileHandle(name, { create: true })).createWritable();
      await writer.write(text);
      await writer.close();
    }
    return good;
  });
  await page.addInitScript(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (this.name === 'recovery.json')
        return Promise.reject(new DOMException('Simulated disk full', 'QuotaExceededError'));
      return original.apply(this, args);
    };
  });
  await page.reload();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(
    '[C]Preserve my last good snapshot',
  );
  await expect(
    page.getByText('Recovery unavailable — save a JSON backup', { exact: true }),
  ).toBeVisible();
  const previous = await page.evaluate(async () =>
    (
      await (
        await (await navigator.storage.getDirectory()).getFileHandle('recovery.previous.json')
      ).getFile()
    ).text(),
  );
  expect(previous).toBe(saved);
  await page.reload();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue(
    '[C]Preserve my last good snapshot',
  );
});

test('alignment rejects changed raw lyrics while unrelated audio edits preserve source timing', async ({
  page,
}) => {
  await probe(page);
  await open(page);
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[C]Original words');
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await page.evaluate(() => {
    (window as unknown as Host).holdKind = 'align';
  });
  const start = async () => {
    await page.getByRole('button', { name: 'Auto-sync', exact: true }).click();
    await page.getByRole('button', { name: 'Start local sync', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as Host).workers.filter((w) => !w.dead && w.request?.cues).length,
        ),
      )
      .toBe(1);
  };
  const complete = () =>
    page.evaluate(() => {
      const worker = (window as unknown as Host).workers.find((w) => !w.dead && w.request?.cues)!;
      const request = worker.request!;
      worker.onmessage?.call(
        worker,
        new MessageEvent('message', {
          data: {
            kind: 'complete',
            stage: 'complete',
            context: request.context,
            cues: request.cues!.map((c) => ({ ...c, timing: 'aligned', confidence: 1 })),
          },
        }),
      );
    });
  await start();
  await useChordEvents(page);
  await page.getByLabel('Lyrics with chords').fill('[G]Changed raw words');
  await complete();
  await expect(
    page.getByRole('alert').filter({ hasText: 'changed during analysis' }),
  ).toBeVisible();
  await expect(page.getByLabel('Lyrics with chords')).toHaveValue('[G]Changed raw words');
  await expect(page.locator('.cue-summary')).toContainText('Original words');
  await expect(page.locator('.timing-aligned')).toHaveCount(0);
  await page.getByRole('button', { name: 'Apply lyrics', exact: true }).click();
  await start();
  await page.getByRole('tab', { name: 'Video', exact: true }).click();
  await page.getByLabel('Audio volume', { exact: true }).press('ArrowLeft');
  await complete();
  await expect(page.getByText('Matched 1/1 lines.', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'Lyrics & chords', exact: true }).click();
  await expect(page.locator('.timing-aligned')).toHaveCount(1);
  await expect(page.locator('.cue-summary')).toContainText('Changed raw words');
});
