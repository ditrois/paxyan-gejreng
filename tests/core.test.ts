import { describe, expect, it } from 'vitest';
import { parseLyrics, alignWords } from '../src/lib/lyrics';
import {
  duration,
  fingerprint,
  gainAt,
  locate,
  newProject,
  projectSchema,
  splitAt,
} from '../src/lib/project';

describe('lyric import and alignment', () => {
  it('keeps Unicode anchors, unknown chords and instrumental cues', () => {
    const { cues, warnings } = parseLyrics('[Verse 1]\n[C]🎸 Aku [G]pulang\n[WeirdChord]', 12);
    expect(cues).toHaveLength(2);
    expect(cues[0].text).toBe('🎸 Aku pulang');
    expect(cues[0].chords.map((c) => c.offset)).toEqual([0, 6]);
    expect(cues[1].text).toBe('');
    expect(cues[1].chords[0].symbol).toBe('WeirdChord');
    expect(warnings[0]).toContain('preserved');
  });
  it('converts chord-above-lyric input without trimming meaningful positions', () => {
    const { cues } = parseLyrics('C       Am\nHello my friend', 6);
    expect(cues[0].text).toBe('Hello my friend');
    expect(cues[0].chords.map((c) => c.offset)).toEqual([0, 8]);
  });
  it('aligns repeated verses monotonically and preserves supplied spelling and manual timing', () => {
    const { cues } = parseLyrics('[C]Hello world\n[G]Hello world\n[Am]Keep this', 12);
    cues[2].timing = 'manual';
    const aligned = alignWords(cues, [
      { text: 'hello', start: 1, end: 1.4 },
      { text: 'world!', start: 1.5, end: 2 },
      { text: 'hello', start: 4, end: 4.4 },
      { text: 'world', start: 4.5, end: 5 },
      { text: 'keep', start: 8, end: 8.5 },
      { text: 'this', start: 8.6, end: 9 },
    ]);
    expect(aligned.slice(0, 2).map((c) => [c.start, c.end])).toEqual([
      [1, 2],
      [4, 5],
    ]);
    expect(aligned[0].text).toBe('Hello world');
    expect(aligned[1].chords[0].at).toBe(4);
    expect(aligned[2].start).toBe(cues[2].start);
    expect(aligned[2].timing).toBe('manual');
  });
  it('does not invent timing when the transcript does not match', () => {
    const { cues } = parseLyrics('[C]Aku pulang', 10);
    const aligned = alignWords(cues, [{ text: 'unrelated', start: 2, end: 3 }]);
    expect(aligned[0].timing).toBe('estimate');
    expect(aligned[0].confidence).toBe(0);
    expect(aligned[0].text).toBe(cues[0].text);
  });
});

describe('non-destructive output time mapping', () => {
  const clips = [
    { id: 'verse', start: 20, end: 25 },
    { id: 'intro', start: 3, end: 7 },
    { id: 'repeat', start: 20, end: 25 },
  ];
  it('maps reordered and repeated source ranges at exact cut boundaries', () => {
    expect(duration(clips)).toBe(14);
    expect(locate(clips, 5)?.sourceTime).toBe(3);
    expect(locate(clips, 10)?.sourceTime).toBe(21);
    expect(locate(clips, 14)?.sourceTime).toBe(25);
  });
  it('splits only valid clip interiors without changing total duration', () => {
    expect(splitAt(clips, 5)).toEqual(clips);
    const split = splitAt(clips, 6.5);
    expect(split).toHaveLength(4);
    expect(duration(split)).toBe(14);
    expect(split[1].end).toBe(4.5);
    expect(split[2].start).toBe(4.5);
  });
  it('applies fades on the edited output timeline', () => {
    const p = newProject();
    p.clips = clips;
    p.intro.enabled = false; // This case measures the source-only audio envelope.
    p.audio = { muted: false, volume: 0.8, fadeIn: 2, fadeOut: 2 };
    expect(gainAt(p, 1)).toBeCloseTo(0.4);
    expect(gainAt(p, 13)).toBeCloseTo(0.4);
    p.audio.muted = true;
    expect(gainAt(p, 5)).toBe(0);
  });
});

describe('project file boundaries', () => {
  it('detects changes in the middle of same-sized source files', async () => {
    const a = new Uint8Array(200_000);
    const b = new Uint8Array(200_000);
    b[100_000] = 1;
    expect(await fingerprint(new File([a], 'same.webm'))).not.toBe(
      await fingerprint(new File([b], 'same.webm')),
    );
  });
  it('rejects foreign versions, malformed intervals and non-finite values', () => {
    expect(projectSchema.safeParse({ ...newProject(), version: 2 }).success).toBe(false);
    expect(
      projectSchema.safeParse({ ...newProject(), clips: [{ id: 'bad', start: 4, end: 1 }] })
        .success,
    ).toBe(false);
    expect(
      projectSchema.safeParse({
        ...newProject(),
        style: { ...newProject().style, fontSize: Infinity },
      }).success,
    ).toBe(false);
  });
  it('rejects duplicate identifiers and source ranges past the original video', () => {
    const p = newProject();
    p.clips = [
      { id: 'same', start: 0, end: 1 },
      { id: 'same', start: 1, end: 2 },
    ];
    expect(projectSchema.safeParse(p).success).toBe(false);
    p.clips = [{ id: 'one', start: 0, end: 9 }];
    p.source = {
      name: 'x',
      size: 2,
      lastModified: 0,
      fingerprint: 'hash',
      duration: 8,
      width: 640,
      height: 360,
      rotation: 0,
    };
    expect(projectSchema.safeParse(p).success).toBe(false);
  });
});
