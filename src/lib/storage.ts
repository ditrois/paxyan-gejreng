import { projectSchema, type Project } from './project';

// File-based recovery only. User-controlled JSON downloads remain the portable backup.
async function directory() {
  return navigator.storage.getDirectory();
}
export async function recover(): Promise<Project | null> {
  try {
    const dir = await directory();
    const candidates: Project[] = [];
    for (const name of ['recovery.json', 'recovery.previous.json']) {
      try {
        const handle = await dir.getFileHandle(name);
        candidates.push(projectSchema.parse(JSON.parse(await (await handle.getFile()).text())));
      } catch {
        /* Try the last complete snapshot. */
      }
    }
    return candidates[0] ?? null;
  } catch {
    return null;
  }
}
export async function saveRecovery(project: Project, known: string | null): Promise<string> {
  const dir = await directory();
  let current: string | null = null;
  try {
    current = await (await (await dir.getFileHandle('recovery.json')).getFile()).text();
  } catch {
    /* First snapshot. */
  }
  if (current !== known)
    throw new Error(
      'Another tab changed recovery. Save a JSON backup, then reload before continuing.',
    );
  if (current) {
    const backup = await (
      await dir.getFileHandle('recovery.previous.json', { create: true })
    ).createWritable();
    await backup.write(current);
    await backup.close();
  }
  const raw = JSON.stringify(project);
  const writer = await (
    await dir.getFileHandle('recovery.json', { create: true })
  ).createWritable();
  await writer.write(raw);
  await writer.close();
  return raw;
}
export async function recoveryRaw() {
  try {
    return await (
      await (await (await directory()).getFileHandle('recovery.json')).getFile()
    ).text();
  } catch {
    return null;
  }
}

export async function clearExportCache() {
  if (!navigator.locks)
    throw new Error('Close other Chordcut tabs before clearing site storage through your browser.');
  return navigator.locks.request('chordcut-export-files', { ifAvailable: true }, async (lock) => {
    if (!lock)
      throw new Error(
        'Another tab is exporting. Wait for it to finish before clearing cached exports.',
      );
    const dir = await directory();
    const entries = (
      dir as FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }
    ).entries();
    let count = 0;
    for await (const [name] of entries)
      if (name.startsWith('chordcut-export-')) {
        await dir.removeEntry(name);
        count++;
      }
    return count;
  });
}
