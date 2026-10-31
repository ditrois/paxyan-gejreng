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
    expect(intro.enabled).toBe(true);
    expect(migrated.intro).toEqual({ enabled: false });
    for (const enabled of [false, true])
      expect(projectSchema.parse({ ...p, intro: { enabled } }).intro.enabled).toBe(enabled);
    expect(migrated.song.artist).toBe(artist);
    expect(introDuration(migrated)).toBe(0);
    migrated.intro.enabled = true;
    expect(outputDuration(migrated)).toBe(0);
  });
  it('includes three output seconds by default across reordered/repeated clips without touching sources', () => {
    const p = newProject();
    p.clips = [
      { id: 'later', start: 2, end: 3 },
      { id: 'first', start: 0, end: 1 },
      { id: 'repeat', start: 2, end: 3 },
    ];
    const original = structuredClone(p.clips);
    expect(outputDuration(p)).toBe(6);
    expect(editedSegments(p).map((s) => [s.outputStart, s.outputEnd])).toEqual([
      [3, 4],
      [4, 5],
      [5, 6],
    ]);
    p.audio = { muted: false, volume: 0.8, fadeIn: 0.5, fadeOut: 0.5 };
    expect(gainAt(p, 2.9)).toBe(0);
    expect(gainAt(p, 3.25)).toBeCloseTo(0.4);
    expect(gainAt(p, 5.75)).toBeCloseTo(0.4);
    expect(p.clips).toEqual(original);
  });
  it('uses the original midpoint under 40 seconds and 00:20 at/above that boundary', () => {
    for (const [seconds, expected] of [
      [0, 0],
      [0.01, 0.005],
      [1.5, 0.75],
      [6, 3],
      [24, 12],
      [30, 15],
      [39.999, 19.9995],
      [40, 20],
      [40.001, 20],
      [60, 20],
    ])
      expect(introFrameTime(seconds)).toBeCloseTo(expected, 6);
  });
  it('keeps the tutorial caption and artist readable at 320×180 thumbnail size', () => {
    const p = newProject();
    p.song.title = 'Rindu Kamu';
    p.song.artist = 'HarmoniA';
    for (const [w, h] of [
      [1280, 720],
      [320, 180],
    ]) {
      const scale = h / 720;
      const { rows } = introLayout(p, w, h, (text, size) => Array.from(text).length * size * 0.6);
      for (const [role, minimum] of [
        ['title', 112],
        ['artist', 96],
        ['label', 64],
      ] as const) {
        const textRows = rows.filter((r) => r.role === role);
        expect(textRows.length).toBeGreaterThan(0);
        expect(textRows.every((r) => r.size >= minimum * scale && r.weight === 900)).toBe(true);
      }
    }
  });
  it('keeps every title and artist character inside landscape and portrait bounds without ellipses', () => {
    const p = newProject();
    p.song.title = 'A very long song title '.repeat(7).slice(0, 160);
    p.song.artist = 'NamaSeniman'.repeat(14).slice(0, 160);
    for (const [w, h] of [
      [1280, 720],
      [720, 1280],
      [720, 720],
      [1920, 1080],
    ]) {
      const measure = (s: string, size: number) => Array.from(s).length * size * 0.6;
      const { rows, badge } = introLayout(p, w, h, measure);
      expect(badge.x).toBeGreaterThan(0);
      expect(badge.x + badge.width).toBeLessThanOrEqual(w * 0.95);
      expect(badge.y).toBeGreaterThan(0);
      expect(badge.y + badge.height).toBeLessThan(h);
      expect(
        rows
          .filter((r) => r.role === 'title')
          .map((r) => r.text)
          .join(''),
      ).toBe(p.song.title);
      expect(
        rows
          .filter((r) => r.role === 'artist')
          .map((r) => r.text)
          .join(''),
      ).toBe(p.song.artist);
      expect(
        rows
          .filter((r) => r.role === 'label')
          .map((r) => r.text)
          .join(''),
      ).toBe('Tutorial Chord Guitar');
      expect(
        rows.every(
          (r) =>
            r.x >= 0 &&
            r.x + measure(r.text, r.size) <= w * 0.95 + 1 &&
            r.y - r.size > 0 &&
            r.y < h,
        ),
      ).toBe(true);
    }
  });
});
