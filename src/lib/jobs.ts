import { z } from 'zod';
import { writeText } from './library';

export const contextSchema = z.object({
  jobId: z.string().uuid(),
  tabId: z.string().uuid(),
  projectId: z.string().max(100),
  revision: z.number().int().nonnegative(),
});
let currentTab: string | undefined;
export function tabId() {
  if (currentTab) return currentTab;
  try {
    const stored = sessionStorage.getItem('chordcut-tab');
    currentTab =
      stored && z.string().uuid().safeParse(stored).success ? stored : crypto.randomUUID();
    sessionStorage.setItem('chordcut-tab', currentTab);
  } catch {
    currentTab = crypto.randomUUID();
  }
  return currentTab;
}
export type JobContext = z.infer<typeof contextSchema>;
// Keep legacy alignment records readable during interrupted-session recovery.
export type JobKind = 'import' | 'align' | 'export';
export type Stage =
  'prepare' | 'decode' | 'model' | 'inference' | 'encode' | 'finalize' | 'storage' | 'complete';
const stageSchema = z.enum([
  'prepare',
  'decode',
  'model',
  'inference',
  'encode',
  'finalize',
  'storage',
  'complete',
]);
const recordSchema = z.object({
  context: contextSchema,
  kind: z.enum(['import', 'align', 'export']),
  stage: stageSchema,
  status: z.enum(['running', 'complete', 'failed', 'canceled', 'interrupted']),
  started: z.number().finite(),
  updated: z.number().finite(),
  reported: z.boolean().optional(),
  format: z.enum(['mp4', 'webm']).optional(),
});
export type JobRecord = z.infer<typeof recordSchema>;
type Diagnostic = {
  jobId: string;
  kind: JobKind;
  stage: Stage;
  status: JobRecord['status'];
  revision: number;
  elapsedMs: number;
};
const events: Diagnostic[] = [];
let queue = Promise.resolve();
export function recordJob(record: JobRecord) {
  const safe = recordSchema.parse(record);
  events.push({
    jobId: safe.context.jobId,
    kind: safe.kind,
    stage: safe.stage,
    status: safe.status,
    revision: safe.context.revision,
    elapsedMs: Math.max(0, safe.updated - safe.started),
  });
  if (events.length > 100) events.shift();
  queue = queue
    .catch(() => {})
    .then(async () => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle('jobs', { create: true });
      const write = async () => {
        const handle = await dir.getFileHandle(safe.context.jobId + '.json', { create: true });
        try {
          const previous = recordSchema.parse(JSON.parse(await (await handle.getFile()).text()));
          if (
            previous.updated > safe.updated ||
            (previous.updated === safe.updated &&
              previous.status !== 'running' &&
              safe.status === 'running')
          )
            return;
        } catch {
          /* The first record may be empty or previously evicted. */
        }
        await writeText(handle, JSON.stringify(safe));
      };
      if (navigator.locks)
        await navigator.locks.request('chordcut-job-' + safe.context.jobId, write);
      else await write();
    });
  void queue.catch(() => {}); // Processing and JSON backups remain usable when recovery storage is unavailable.
}
export async function interruptedJobs() {
  try {
    const root = await navigator.storage.getDirectory(),
      dir = await root.getDirectoryHandle('jobs', { create: true });
    const entries = (
      dir as FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }
    ).entries();
    const running: JobRecord[] = [],
      pending = new Map<string, JobRecord>();
    let count = 0;
    for await (const [name] of entries) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      try {
        const file = await (await dir.getFileHandle(name)).getFile();
        if (file.size > 5000) continue;
        const job = recordSchema.parse(JSON.parse(await file.text()));
        if (
          job.context.tabId === tabId() &&
          (job.status === 'running' || (job.status === 'interrupted' && !job.reported))
        ) {
          pending.set(job.context.jobId, job);
          if (job.status === 'running') running.push(job);
        } else if (job.status !== 'running' && Date.now() - job.updated > 7 * 86400_000)
          await dir.removeEntry(name);
      } catch {
        /* Malformed diagnostic records cannot affect projects. */
      }
      if (++count >= 100) break;
    }
    if (!pending.size) return [];
    if (running.length && navigator.locks)
      await navigator.locks.request('chordcut-heavy', { ifAvailable: true }, async (heavy) => {
        if (!heavy) return; // Report the unfinished job even when cleanup must wait.
        await navigator.locks.request(
          'chordcut-export-files',
          { ifAvailable: true },
          async (lock) => {
            if (!lock) return;
            for (const job of running) {
              if (job.kind === 'export' && job.format) {
                const file = `chordcut-export-${job.context.jobId}.${job.format}`;
                const outputs = await root.getDirectoryHandle('outputs', { create: true });
                let complete = false;
                try {
                  await outputs.getFileHandle(file + '.json');
                  complete = true;
                } catch {}
                if (complete) {
                  recordJob({ ...job, status: 'complete', stage: 'complete', updated: Date.now() });
                  pending.delete(job.context.jobId);
                  continue;
                }
                await root.removeEntry(file).catch(() => {});
              }
              const repaired: JobRecord = {
                ...job,
                status: 'interrupted',
                reported: false,
                updated: Date.now(),
              };
              recordJob(repaired);
              pending.set(job.context.jobId, repaired);
            }
          },
        );
      });
    return [...pending.values()];
  } catch {
    return [];
  }
}

export function diagnostics() {
  return {
    version: 1,
    application: 'Chordcut',
    events: [...events],
    capabilities: {
      secureContext: typeof isSecureContext !== 'undefined' && isSecureContext,
      worker: typeof Worker !== 'undefined',
      webCodecs: typeof VideoEncoder !== 'undefined',
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      opfs: typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory,
      webLocks: typeof navigator !== 'undefined' && !!navigator.locks,
    },
  };
}
export async function cleanPartial(record: JobRecord) {
  if (record.kind !== 'export' || !record.format) return;
  try {
    const root = await navigator.storage.getDirectory(),
      name = `chordcut-export-${record.context.jobId}.${record.format}`;
    const clean = async () => {
      const outputs = await root.getDirectoryHandle('outputs', { create: true });
      try {
        await outputs.getFileHandle(name + '.json');
        return;
      } catch {}
      await root.removeEntry(name).catch(() => {});
    };
    if (navigator.locks) await navigator.locks.request('chordcut-export-files', clean);
  } catch {
    /* A later reload/cache clear can remove app-owned scratch output. */
  }
}
