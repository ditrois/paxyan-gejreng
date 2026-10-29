import { describe, expect, it } from 'vitest';
import { newProject, type Project } from '../src/lib/project';
import { parseLyrics, parseTextSubtitles } from '../src/lib/lyrics';
import { splitCue } from '../src/lib/timing';
import { originalProject, plainProject } from '../src/lib/plain-project';

function legacy(): Project {
  const p = newProject();
  p.subtitleMode = 'chords';
  p.lyrics = 'C G\nFirst words\nAm Em\nNext words\nF C\nThird words\nDm G\nLast words';
  p.cues = parseLyrics(p.lyrics, 8).cues;
  p.cues.forEach((c, i) => {
    c.start = i * 2 + 0.1;
    c.end = i * 2 + 1.8;
    c.timing = 'manual';
  });
  p.clips = [{ id: 'clip', start: 0, end: 8 }];
  return p;
}
describe('retiring the separated chord editor', () => {
  it('retains an oversized legacy block for explicit review instead of hanging recovery', () => {
    const old = newProject();
    old.subtitleMode = 'chords';
    old.lyrics = '[C]' + 'x'.repeat(4000);
    old.cues = parseLyrics(old.lyrics, 4).cues;
    const next = plainProject(old);
    expect(next.cues).toEqual([]);
    expect(next.lyrics).toBe(old.lyrics);
    expect(originalProject(next)).toEqual(old);
  });
  it('regroups original rows and carries matching outer timing without chord events', () => {
    const old = legacy(),
      next = plainProject(old);
    expect(next.cues).toHaveLength(2);
    expect(next.subtitleMode).toBe('text');
    expect(next.cues.map((c) => [c.start, c.end])).toEqual([
      [0.1, 3.8],
      [4.1, 7.8],
    ]);
    expect(next.cues.every((c) => c.textBlock && !c.chords.length && c.timing === 'estimate')).toBe(
      true,
    );
    expect(next.lyrics).toBe(old.lyrics);
    expect(next.clips).toEqual(old.clips);
    expect(originalProject(next)).toEqual(old);
  });
  it('does not revert direct cue wording edits to an older import sheet', () => {
    const old = legacy();
    old.cues[0].text = 'Edited words';
    const next = plainProject(old);
    expect(next.lyrics).toContain('Edited words');
    expect(next.cues[0].text).toContain('Edited words');
    expect(originalProject(next)!.lyrics).toBe(old.lyrics);
    expect(originalProject(next)!.cues).toEqual(old.cues);
  });
  it('is idempotent and never nests or replaces the original backup', () => {
    const first = plainProject(legacy());
    expect(plainProject(first)).toBe(first);
    expect(first.revision).toBe(1);
    expect(originalProject(first)!.originalProject).toBeUndefined();
  });
  it('repairs old one-pair text imports with repeated wording and preserves outer timing', () => {
    const old = newProject();
    const pair = 'C G\nRepeated words';
    old.lyrics = [pair, pair, 'Am Em\nLast words'].join('\n\n');
    old.cues = [pair, pair, 'Am Em\nLast words'].map((text, i) => ({
      ...parseTextSubtitles(text, 2).cues[0],
      start: i * 2 + 0.1,
      end: i * 2 + 1.8,
      timing: 'aligned' as const,
    }));
    const next = plainProject(old);
    expect(next.lyrics).toBe(old.lyrics);
    expect(next.cues.map((c) => c.text)).toEqual([pair + '\n' + pair, 'Am Em\nLast words']);
    expect(next.cues.map((c) => [c.start, c.end])).toEqual([
      [0.1, 3.8],
      [4.1, 5.8],
    ]);
    expect(next.cues.every((c) => c.timing === 'estimate' && !c.chords.length)).toBe(true);
    expect(originalProject(next)).toEqual(old);
    expect(plainProject(next)).toBe(next);
  });
  it('preserves deliberate splits and directly edited text when opening a text project', () => {
    const p = newProject();
    p.lyrics = 'C G\nFirst words\n\nAm Em\nNext words';
    const cue = parseTextSubtitles(p.lyrics, 4).cues[0];
    p.cues = splitCue(cue, 2)!;
    expect(plainProject(p)).toBe(p);
    p.cues.forEach((c) => {
      c.timing = 'estimate';
    });
    p.cues[0].text = 'C G\nEdited words';
    expect(plainProject(p)).toBe(p);
  });
});
