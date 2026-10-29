import { describe, expect, it } from 'vitest';
import {
  editedSegments,
  gainAt,
  introDuration,
  introFrameTime,
  newProject,
  outputDuration,
  projectSchema,
} from '../src/lib/project';
import { introLayout } from '../src/lib/intro';

describe('tutorial intro contract', () => {
  it('keeps old project duration and defaults missing artist and intro safely', () => {
    const { intro, ...p } = newProject();
    const { artist, ...song } = p.song;
    const migrated = projectSchema.parse({ ...p, song });
    expect(migrated.intro).toEqual(intro);
    expect(migrated.song.artist).toBe(artist);
    expect(introDuration(migrated)).toBe(0);
    migrated.intro.enabled = true;
    expect(outputDuration(migrated)).toBe(0);
  });
  it('adds ten output seconds across reordered/repeated clips and shifts fades without touching sources', () => {
    const p = newProject();
    p.intro.enabled = true;
    p.clips = [
      { id: 'later', start: 2, end: 3 },
      { id: 'first', start: 0, end: 1 },
      { id: 'repeat', start: 2, end: 3 },
    ];
    const original = structuredClone(p.clips);
    expect(outputDuration(p)).toBe(13);
    expect(editedSegments(p).map((s) => [s.outputStart, s.outputEnd])).toEqual([
      [10, 11],
      [11, 12],
      [12, 13],
    ]);
    p.audio = { muted: false, volume: 0.8, fadeIn: 0.5, fadeOut: 0.5 };
    expect(gainAt(p, 9.9)).toBe(0);
    expect(gainAt(p, 10.25)).toBeCloseTo(0.4);
    expect(gainAt(p, 12.75)).toBeCloseTo(0.4);
    expect(p.clips).toEqual(original);
  });
  it('selects the original frame at 20 seconds and a decodable last frame for short videos', () => {
    expect(introFrameTime(24)).toBe(20);
    expect(introFrameTime(20.01)).toBe(20);
    expect(introFrameTime(20)).toBeCloseTo(19.999);
    expect(introFrameTime(6)).toBeCloseTo(5.999);
    expect(introFrameTime(0.01)).toBeCloseTo(0.009);
    for (const fps of [24, 25, 30, 60, 120])
      expect(Math.floor(introFrameTime(1) * fps)).toBe(fps - 1);
  });
  it('keeps every title and artist character inside landscape and portrait bounds without ellipses', () => {
    const p = newProject();
    p.song.title = 'A very long song title '.repeat(7).slice(0, 160);
    p.song.artist = 'NamaSeniman'.repeat(14).slice(0, 160);
    for (const [w, h] of [
      [1280, 720],
      [720, 1280],
    ]) {
      const measure = (s: string, size: number) => Array.from(s).length * size * 0.6;
      const rows = introLayout(p, w, h, measure);
      expect(
        rows
          .filter((r) => r.weight === 700)
          .map((r) => r.text)
          .join(''),
      ).toBe(p.song.title);
      expect(
        rows
          .filter((r) => r.color === '#e3eadc')
          .map((r) => r.text)
          .join(''),
      ).toBe(p.song.artist);
      expect(
        rows
          .filter((r) => r.color === '#d7f78b')
          .map((r) => r.text)
          .join(''),
      ).toBe('Tutorial Gitar');
      expect(rows.every((r) => measure(r.text, r.size) <= w * 0.8 + 1 && r.y > 0 && r.y < h)).toBe(
        true,
      );
    }
  });
});
