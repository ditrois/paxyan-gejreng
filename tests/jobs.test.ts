import { describe, expect, it } from 'vitest';
import {
  workerRequestSchema,
  workerResultSchema,
  alignResultSchema,
} from '../src/lib/worker-contracts';
import { diagnostics, recordJob } from '../src/lib/jobs';
import { newProject } from '../src/lib/project';
import { useEditor } from '../src/lib/store';

describe('processing contracts and safe diagnostics', () => {
  const context = {
    jobId: crypto.randomUUID(),
    tabId: crypto.randomUUID(),
    projectId: 'PRIVATE PROJECT ID',
    revision: 2,
  };
  it('rejects malformed contexts/progress and accepts an immutable source snapshot', () => {
    const project = newProject(),
      file = new File(['bytes'], 'private-source.webm');
    expect(
      workerRequestSchema.safeParse({
        kind: 'export',
        context,
        file,
        project,
        format: 'webm',
        name: 'out.webm',
      }).success,
    ).toBe(true);
    expect(
      workerRequestSchema.safeParse({
        kind: 'export',
        context: { ...context, jobId: 'wrong' },
        file,
        project,
        format: 'webm',
        name: 'out.webm',
      }).success,
    ).toBe(false);
    expect(
      workerResultSchema.safeParse({
        kind: 'progress',
        context,
        stage: 'encode',
        progress: NaN,
        message: 'Bad',
      }).success,
    ).toBe(false);
    expect(
      alignResultSchema.safeParse({
        kind: 'complete',
        context,
        stage: 'complete',
        cues: [{ id: 'bad' }],
      }).success,
    ).toBe(false);
  });
  it('diagnostics omit project names, IDs, source paths and raw error messages', () => {
    recordJob({
      context,
      kind: 'export',
      stage: 'encode',
      status: 'failed',
      started: 100,
      updated: 200,
    });
    const raw = JSON.stringify(diagnostics());
    expect(raw).not.toContain(context.projectId);
    expect(raw).not.toContain('private-source');
    expect(raw).toContain('encode');
  });
  it('recovering a project advances the session epoch without rewriting its content revision', () => {
    const p = newProject();
    p.revision = 12;
    useEditor.getState().replace(p);
    expect(useEditor.getState().project.revision).toBe(12);
    useEditor.getState().edit((next) => {
      next.name = 'Edited';
    });
    expect(useEditor.getState().project.revision).toBeGreaterThan(12);
    useEditor.getState().undo();
    expect(useEditor.getState().project.name).toBe(p.name);
    expect(useEditor.getState().project.revision).toBe(useEditor.getState().revision);
  });
});
