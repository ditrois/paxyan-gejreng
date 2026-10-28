import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { newProject, type Cue } from '../src/lib/project';
import { scoreTiming } from '../scripts/timing-score.ts';

function sample() {
  const draft = newProject();
  draft.source = {
    name: 'private-source.webm',
    fingerprint: 'f'.repeat(64),
    duration: 20,
    size: 100,
    lastModified: 0,
    width: 640,
    height: 360,
    rotation: 0,
  };
  draft.lyrics = '[C]Private repeated lyric\n[G]Private repeated lyric';
  draft.cues = [1, 5].map((start, i): Cue => ({
    id: `cue-${i}`,
    text: 'Private repeated lyric',
    start,
    end: start + 1,
    timing: 'aligned',
    confidence: 1,
    section: '',
    chords: [{ id: `chord-${i}`, symbol: i ? 'G' : 'C', offset: 0, at: start }],
  }));
  const reference = {
    version: 1 as const,
    caseId: 'synthetic-scoring-test',
    language: 'id' as const,
    kind: 'singing' as const,
    rights: 'Synthetic test data; no recording.',
    sourceFingerprint: draft.source.fingerprint,
    cues: draft.cues.map((c) => ({ text: c.text, start: c.start, end: c.end, alignable: true })),
  };
  return { draft, reference };
}

describe('annotated timing acceptance metrics', () => {
  it('counts unmatched boundaries as failures instead of inflating accuracy', () => {
    const { draft, reference } = sample();
    draft.cues[1].timing = 'estimate';
    const result = scoreTiming(reference, draft);
    expect(result.automatic).toMatchObject({
      matchedLines: 1,
      coverage: 0.5,
      boundaryCount: 4,
      measuredBoundaries: 2,
      boundariesWithin500ms: 2,
      within500msFraction: 0.5,
      candidatePass: false,
    });
    expect(result.automatic.lines[1].startErrorMs).toBeNull();
    expect(JSON.stringify(result)).not.toContain('Private repeated lyric');
    expect(JSON.stringify(result)).not.toContain('private-source');
  });
  it('scores repeated occurrences in order and includes both line boundaries', () => {
    const { draft, reference } = sample();
    draft.cues[0].start = 5;
    draft.cues[0].end = 6;
    draft.cues[1].start = 1;
    draft.cues[1].end = 2;
    const result = scoreTiming(reference, draft).automatic;
    expect(result.within500msFraction).toBe(0);
    expect(result.measuredErrorMs).toEqual({ median: 4000, p90: 4000, max: 4000 });
  });
  it('uses the inclusive 500 ms threshold and rejects values just beyond it', () => {
    const { draft, reference } = sample();
    draft.cues.forEach((c) => {
      c.start += 0.5;
      c.end += 0.5;
    });
    expect(scoreTiming(reference, draft).automatic.candidatePass).toBe(true);
    draft.cues[1].end += 0.0001;
    expect(scoreTiming(reference, draft).automatic).toMatchObject({
      boundariesWithin500ms: 3,
      within500msFraction: 0.75,
      candidatePass: false,
    });
  });
  it('reports false alignment on non-alignable material without a fictitious empty pass', () => {
    const { draft, reference } = sample();
    reference.cues.forEach((c) => {
      c.alignable = false;
    });
    const result = scoreTiming(reference, draft).automatic;
    expect(result).toMatchObject({
      annotatedLines: 0,
      falseAlignments: 2,
      candidatePass: null,
      within500msFraction: null,
    });
    expect(result.measuredErrorMs.max).toBeNull();
  });
  it('averages the middle two errors for an even sample and uses nearest-rank p90', () => {
    const { draft, reference } = sample();
    draft.cues[0].end += 0.1;
    draft.cues[1].start += 0.3;
    draft.cues[1].end += 1;
    const result = scoreTiming(reference, draft).automatic;
    expect(result.measuredErrorMs.median).toBeCloseTo(200);
    expect(result.measuredErrorMs.p90).toBe(1000);
    expect(result.within500msFraction).toBe(0.75);
  });
  it('refuses source mismatch, selected subsets, rewritten text and pre-corrected drafts', () => {
    const { draft, reference } = sample();
    expect(() => scoreTiming({ ...reference, sourceFingerprint: 'a'.repeat(64) }, draft)).toThrow(
      'fingerprints',
    );
    expect(() => scoreTiming({ ...reference, cues: reference.cues.slice(1) }, draft)).toThrow(
      'every cue',
    );
    expect(() =>
      scoreTiming(
        { ...reference, cues: reference.cues.map((c) => ({ ...c, text: 'different' })) },
        draft,
      ),
    ).toThrow('every cue');
    draft.cues[0].timing = 'manual';
    expect(() => scoreTiming(reference, draft)).toThrow('untouched automatic draft');
  });
  it('counts timing edits separately from human-reported effort and validates corrected identity', () => {
    const { draft, reference } = sample();
    draft.cues[1].timing = 'estimate';
    const corrected = structuredClone(draft);
    corrected.cues[0].timing = 'manual';
    corrected.cues[0].start += 0.3;
    corrected.cues[0].end += 0.4;
    corrected.cues[0].chords[0].at += 0.2;
    expect(scoreTiming(reference, draft).correction).toBeNull();
    const correction = scoreTiming(
      { ...reference, correctionSeconds: 32 },
      draft,
      corrected,
    ).correction;
    expect(correction).toMatchObject({
      changedLines: 1,
      changedBoundaries: 2,
      changedChordTimes: 1,
      humanReportedSeconds: 32,
      accuracy: { matchedLines: 1, within500msFraction: 0.5 },
    });
    corrected.cues[0].chords[0].offset = 1;
    expect(() => scoreTiming(reference, draft, corrected)).toThrow('preserve source');
  });
  it('runs the local JSON CLI and sanitizes malformed-input errors', async () => {
    const { draft, reference } = sample();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chordcut-score-'));
    try {
      const ref = path.join(dir, 'reference.json'),
        project = path.join(dir, 'private-name.json');
      await writeFile(ref, JSON.stringify(reference));
      await writeFile(project, JSON.stringify(draft));
      const report = JSON.parse(
        execFileSync(process.execPath, ['scripts/score-timing.mjs', ref, project], {
          encoding: 'utf8',
        }),
      );
      expect(report.automatic.within500msFraction).toBe(1);
      expect(report.inputSha256).toHaveLength(2);
      await writeFile(ref, JSON.stringify({ ...reference, language: 'private invalid data' }));
      const failed = spawnSync(process.execPath, ['scripts/score-timing.mjs', ref, project], {
        encoding: 'utf8',
      });
      expect(failed.status).toBe(1);
      expect(failed.stdout).toBe('');
      expect(failed.stderr).toBe('Invalid reference/project timing data.\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
