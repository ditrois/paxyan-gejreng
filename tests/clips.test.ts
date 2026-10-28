import { describe, expect, it } from 'vitest';
import {
  clipFrames,
  clipSegments,
  cuesForSegments,
  lastClipSample,
  MIN_CLIP,
  reorderClips,
  trimClip,
} from '../src/lib/clips';
import { duration, locate, newProject, projectSchema, splitAt } from '../src/lib/project';
import { parseLyrics } from '../src/lib/lyrics';

describe('source range editing', () => {
  const clips = [
    { id: 'a', start: 2.017, end: 4.193 },
    { id: 'b', start: 0, end: 1 },
    { id: 'repeat', start: 2.017, end: 4.193 },
  ];
  it('reorders by stable identity without changing ranges, total duration or the input', () => {
    const reordered = reorderClips(clips, 'a', 2);
    expect(reordered.map((c) => c.id)).toEqual(['b', 'repeat', 'a']);
    expect(reordered[2]).toBe(clips[0]);
    expect(duration(reordered)).toBeCloseTo(duration(clips), 12);
    expect(clips[0].id).toBe('a');
    expect(reorderClips(clips, 'missing', 1)).toBe(clips);
    expect(reorderClips(clips, 'b', 1)).toBe(clips);
    expect(reorderClips(clips, 'a', NaN)).toBe(clips);
  });
  it('bounds trims to the source and a nonempty range, snapping only interactive edits', () => {
    expect(trimClip(clips[0], 'start', -2, 6).start).toBe(0);
    expect(trimClip(clips[0], 'end', 12, 6).end).toBe(6);
    expect(trimClip(clips[0], 'start', 8, 6).start).toBeCloseTo(clips[0].end - MIN_CLIP, 12);
    expect(trimClip(clips[0], 'end', 0, 6).end).toBeCloseTo(clips[0].start + MIN_CLIP, 12);
    expect(trimClip(clips[0], 'start', 2.071, 6).start).toBeCloseTo(2 + 2 / 30, 12);
    expect(trimClip(clips[0], 'start', 2.071, 6, false).start).toBe(2.071);
    expect(trimClip(clips[0], 'end', NaN, 6)).toBe(clips[0]);
    expect(clips[0].start).toBe(2.017);
  });
  it('splits fractional source timestamps without cumulative rounding or empty pieces', () => {
    const at = 0.067;
    const result = splitAt(clips, at);
    expect(result[0].end).toBeCloseTo(2.084, 12);
    expect(result[1].start).toBe(result[0].end);
    expect(duration(result)).toBeCloseTo(duration(clips), 12);
    expect(splitAt(clips, 0.001)).toBe(clips);
    expect(splitAt(clips, clips[0].end - clips[0].start)).toBe(clips);
    expect(locate(result, at)?.clip.id).toBe(result[1].id);
  });
  it('rejects malformed, empty and reversed source ranges in portable projects', () => {
    for (const range of [
      { start: 1, end: 1 },
      { start: 2, end: 1 },
      { start: -1, end: 1 },
      { start: NaN, end: 1 },
    ])
      expect(
        projectSchema.safeParse({ ...newProject(), clips: [{ id: 'bad', ...range }] }).success,
      ).toBe(false);
    expect(projectSchema.safeParse({ ...newProject(), clips: [] }).success).toBe(true);
    const maximum = Array.from({ length: 500 }, (_, n) => ({ id: `c${n}`, start: 0, end: 1 }));
    expect(splitAt(maximum, 0.5)).toBe(maximum);
  });
});

describe('shared clip mapping', () => {
  it('clips cue intervals and repeats independent chord events without changing source cues', () => {
    const cues = parseLyrics('[C]Spanning [G]words', 7).cues;
    cues[0].start = 1;
    cues[0].end = 6;
    cues[0].chords[0].at = 1.5;
    cues[0].chords[1].at = 4;
    const original = structuredClone(cues);
    const segments = clipSegments([
      { id: 'a', start: 2, end: 4 },
      { id: 'b', start: 4, end: 7 },
      { id: 'r', start: 2, end: 4 },
    ]);
    const instances = cuesForSegments(segments, cues);
    expect(instances.map((c) => [c.start, c.end])).toEqual([
      [0, 2],
      [2, 4],
      [5, 7],
    ]);
    expect(new Set(instances.map((c) => c.key)).size).toBe(3);
    expect(instances.map((c) => c.chords.map((ch) => ch.at))).toEqual([[], [2], []]);
    expect(
      locate(
        segments.map((s) => s.clip),
        2,
      )?.sourceTime,
    ).toBe(4);
    expect(cues).toEqual(original);
  });
  it('samples fractional/VFR source seconds at exact cuts with no extra frame or duration drift', () => {
    const clips = [
      { id: 'a', start: 0.017, end: 0.218 },
      { id: 'b', start: 4.193, end: 4.393 },
      { id: 'r', start: 0.017, end: 0.218 },
    ];
    const segments = clipSegments(clips);
    const frames = segments.flatMap((s) => [...clipFrames(s)]);
    expect(segments.map((s) => [...clipFrames(s)].length)).toEqual([7, 6, 7]);
    expect(frames.reduce((sum, f) => sum + f.duration, 0)).toBeCloseTo(duration(clips), 12);
    expect(frames.at(-1)!.outputTime + frames.at(-1)!.duration).toBeCloseTo(duration(clips), 12);
    for (const segment of segments) {
      const samples = [...clipFrames(segment)];
      expect(samples[0].sourceTime).toBe(segment.clip.start);
      expect(samples.at(-1)!.sourceTime).toBeLessThan(segment.clip.end);
      expect(samples.at(-1)!.sourceTime).toBe(lastClipSample(segment.clip));
      expect(samples.every((f) => f.duration > 0 && f.duration <= 1 / 30)).toBe(true);
    }
    for (let n = 1; n < frames.length; n++)
      expect(frames[n].outputTime).toBeGreaterThan(frames[n - 1].outputTime);
  });
});
