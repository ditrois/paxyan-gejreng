import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';
import { outputDuration, projectSchema, type Project } from './project';

export async function writeText(handle: FileSystemFileHandle, text: string) {
  const writer = await handle.createWritable();
  try {
    await writer.write(text);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}
const projectName = (id: string) =>
  'project-' +
  Array.from(sha256(new TextEncoder().encode(id)))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('') +
  '.json';
const projectDirectory = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle('projects', { create: true });
const entries = (dir: FileSystemDirectoryHandle) =>
  (
    dir as FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }
  ).entries();
export async function retainProject(project: Project) {
  const dir = await projectDirectory(),
    name = projectName(project.id);
  let count = 0,
    exists = false;
  for await (const [file] of entries(dir)) {
    if (file === name) exists = true;
    if (/^project-[a-f0-9]{64}\.json$/.test(file)) count++;
  }
  if (!exists && count >= 50)
    throw new Error(
      'The on-device project library is full (50 projects). Save a JSON backup and remove an older local copy.',
    );
  await writeText(
    await dir.getFileHandle(name, { create: true }),
    JSON.stringify(projectSchema.parse(project)),
  );
}
export interface LocalProject {
  file: string;
  id: string;
  name: string;
  source: string;
  duration: number;
  updated: number;
}
export async function listProjects() {
  const dir = await projectDirectory(),
    result: LocalProject[] = [];
  for await (const [name] of entries(dir)) {
    if (!/^project-[a-f0-9]{64}\.json$/.test(name)) continue;
    try {
      const file = await (await dir.getFileHandle(name)).getFile();
      if (file.size > 10_000_000) continue;
      const p = projectSchema.parse(JSON.parse(await file.text()));
      result.push({
        file: name,
        id: p.id,
        name: p.name,
        source: p.source?.name ?? 'No source selected',
        duration: outputDuration(p),
        updated: file.lastModified,
      });
    } catch {
      /* Other complete projects remain accessible. */
    }
    if (result.length >= 50) break;
  }
  return result.sort((a, b) => b.updated - a.updated);
}
export async function openLocalProject(name: string) {
  if (!/^project-[a-f0-9]{64}\.json$/.test(name)) throw new Error('Invalid project reference.');
  return (await (await projectDirectory()).getFileHandle(name)).getFile();
}
export async function removeLocalProject(name: string) {
  if (!/^project-[a-f0-9]{64}\.json$/.test(name)) throw new Error('Invalid project reference.');
  await (await projectDirectory()).removeEntry(name);
}

const outputSchema = z.object({
  file: z.string().regex(/^chordcut-export-[a-z0-9-]+\.(mp4|webm)$/),
  name: z.string().max(300),
  revision: z.number().int().nonnegative(),
  created: z.number().finite(),
  size: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type LocalOutput = z.infer<typeof outputSchema>;
const outputDirectory = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle('outputs', { create: true });
export async function retainOutput(output: LocalOutput) {
  const safe = outputSchema.parse(output);
  await writeText(
    await (await outputDirectory()).getFileHandle(safe.file + '.json', { create: true }),
    JSON.stringify(safe),
  );
}
export async function listOutputs() {
  const dir = await outputDirectory(),
    root = await navigator.storage.getDirectory(),
    result: LocalOutput[] = [];
  for await (const [name] of entries(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const file = await (await dir.getFileHandle(name)).getFile();
      if (file.size > 10_000) continue;
      const output = outputSchema.parse(JSON.parse(await file.text()));
      await (await root.getFileHandle(output.file)).getFile();
      result.push(output);
    } catch {
      /* Missing/evicted outputs are not downloadable. */
    }
    if (result.length >= 50) break;
  }
  return result.sort((a, b) => b.created - a.created);
}
export async function openOutput(output: LocalOutput) {
  const safe = outputSchema.parse(output);
  return (await (await navigator.storage.getDirectory()).getFileHandle(safe.file)).getFile();
}
export async function storageBudget(seconds: number, bitrate = 4_128_000) {
  const estimatedBytes = Math.ceil(((seconds * bitrate) / 8) * 1.3) + 4 * 1024 ** 2;
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
  return {
    estimatedBytes,
    available: quota !== undefined && usage !== undefined ? Math.max(0, quota - usage) : null,
  };
}
