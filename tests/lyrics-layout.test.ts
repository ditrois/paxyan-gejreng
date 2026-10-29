import { describe, expect, it } from 'vitest';
import { parseLyrics } from '../src/lib/lyrics';
import { editCueText, reconcileCues, serializeCue } from '../src/lib/lyric-edit';
import { newProject } from '../src/lib/project';
import { overlayLayout } from '../src/lib/layout';

describe('lossless lyric import and anchors', () => {
  it('retains exact source formatting separately from timing cues', () => {
    const input =
      'Intro : A F#m C#m D A\r\nD                             Bm\r\n  Keep these words  \r\n                                F#m\r\nNext line\r\n\r\nReff\r\nA\tF#m\r\n  ';
    const result = parseLyrics(input, 12);
    expect(result.sourceText).toBe(input);
    expect(result.review).toBe(true);
    expect(result.warnings.join(' ')).not.toContain('Converted');
    expect(result.cues.some((c) => c.chords.some((ch) => ch.symbol === 'F#m'))).toBe(true);
  });
  it('round-trips canonical Unicode chords, extended/slash symbols and metadata', () => {
    const input =
      '{title: Pulang}\r\n{key: D}\r\n{capo: 2}\r\n[Verse 1]\r\n[Am]Aku [G/B]bernyanyi 🎸\r\n[C#m7b5]';
    const result = parseLyrics(input, 6);
    expect(result.metadata).toEqual({ title: 'Pulang', key: 'D', capo: 2 });
    expect(result.cues[0].section).toBe('Verse 1');
    expect(serializeCue(result.cues[0])).toBe('[Am]Aku [G/B]bernyanyi 🎸');
    expect(serializeCue(result.cues[1])).toBe('[C#m7b5]');
    expect(result.warnings).toEqual([]);
    const malformed = parseLyrics('{mystery: keep me}\n[OddChord]word [broken', 6);
    expect(malformed.cues[0].text).toContain('keep me');
    expect(malformed.cues[1].text).toContain('[broken');
    expect(malformed.cues[1].chords[0].symbol).toBe('OddChord');
    expect(malformed.review).toBe(true);
  });
  it('reviews above-line and instrumental conversion without consuming the next chord row', () => {
    const result = parseLyrics('C       Am\nHello my friend\nG D\nC Am', 8);
    expect(result.review).toBe(true);
    expect(result.cues).toHaveLength(3);
    expect(result.cues[0].chords[1].offset).toBe(8);
    expect(result.cues[1].text).toBe('');
    expect(result.cues[2].chords.map((c) => c.symbol)).toEqual(['C', 'Am']);
    expect(result.cues[1].chords[1].at).toBeGreaterThan(result.cues[1].chords[0].at);
  });
  it('keeps unaffected IDs, manual timestamps and chord anchors across inserted/repeated lines', () => {
    const old = parseLyrics('[C]Same line\n[G]Other line\n[C]Same line', 9).cues;
    old.forEach((c) => {
      c.timing = 'manual';
      c.confidence = 1;
    });
    const parsed = parseLyrics('[Am]New intro\n[C]Same line\n[G]Other line\n[C]Same line', 9).cues;
    const result = reconcileCues(old, parsed);
    expect(result.slice(1)).toEqual(old);
    expect(result[0].timing).toBe('estimate');
    const changed = editCueText(old[0], '🎸 ' + old[0].text);
    expect(changed.id).toBe(old[0].id);
    expect(changed.start).toBe(old[0].start);
    expect(changed.chords[0].id).toBe(old[0].chords[0].id);
    expect(changed.chords[0].offset).toBe(2);
    expect(changed.timing).toBe('estimate');
    const suffix = parseLyrics('Hello [G]world', 3).cues[0];
    expect(editCueText(suffix, '🎸 Hello world').chords[0].offset).toBe(8);
  });
});

describe('bounded overlay layout', () => {
  const measure = (text: string, size: number) => Array.from(text).length * size * 0.6;
  it('keeps stacked chords above the same word instead of shifting them to another anchor', () => {
    const p = newProject(),
      cue = parseLyrics('[C][G][Am]One word', 3).cues[0];
    const layout = overlayLayout(p, cue, 1280, 720, measure);
    expect(new Set(layout.rows[0].chords.map((c) => c.x)).size).toBe(1);
    expect(new Set(layout.rows[0].chords.map((c) => c.y)).size).toBe(3);
    expect(layout.warnings).toEqual([]);
  });
  it('bounds long/crowded overlays, flags truncation and preserves all source text/events', () => {
    const p = newProject(),
      cue = parseLyrics('[C]' + 'word '.repeat(600), 6).cues[0],
      original = structuredClone(cue);
    const layout = overlayLayout(p, cue, 720, 1280, measure);
    expect(layout.warnings.join(' ')).toContain('Split');
    expect(layout.box.y).toBeGreaterThan(0);
    expect(layout.box.y + layout.box.height).toBeLessThan(1280);
    expect(cue).toEqual(original);
    expect(() => parseLyrics('one\n'.repeat(1501), 6)).toThrow('1,500');
  });
});
