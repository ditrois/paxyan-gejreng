import { describe, expect, it } from 'vitest';
import { alignWords, parseLyrics, parseTextSubtitles } from '../src/lib/lyrics';
import { newProject, projectSchema } from '../src/lib/project';
import { overlayLayout } from '../src/lib/layout';
import { mergeCues, splitCue } from '../src/lib/timing';
import { reconcileCues } from '../src/lib/lyric-edit';

const first = 'C\u00a0               G\n  First lyric row  \nAm\tEm\nSecond lyric row';
const second = 'F             C\nThird lyric row\nDm            G\nFourth lyric row';
describe('plain text subtitle blocks', () => {
  it('keeps multiline intro/outro and Int./Musik continuations apart from complete lyric pairs', () => {
    const intro = 'Intro : G D C G Em C G..\n        G D C G Em C G..';
    const verse = 'G         D\nFirst words\nEm        C\nNext words';
    const interlude = 'Int. G D C G Em C G..';
    const music =
      'Musik : G D C G Em C G..\n        G D C G Em C G..\n        D..C..G..G..\n        D..C..G..G..\n        D..C..G D Em..\n        C..D..G..C-C D-D';
    const outro = 'Outro : G D C G Em C G..\n        G D C G Em C G..';
    const raw = [intro, verse, interlude, verse, music, verse, outro, verse].join('\n\n');
    const result = parseTextSubtitles(raw, 27);
    expect(result.sourceText).toBe(raw);
    expect(result.cues.map((c) => c.text)).toEqual([
      intro,
      verse,
      interlude,
      verse,
      music.split('\n').slice(0, 4).join('\n'),
      music.split('\n').slice(4).join('\n'),
      verse,
      outro,
      verse,
    ]);
    expect(
      result.cues.every(
        (c) => c.textBlock && c.chords.length === 0 && c.text.split('\n').length <= 4,
      ),
    ).toBe(true);
    expect(result.cues.flatMap((c) => c.text.split('\n'))).toEqual(
      raw.split('\n').filter((s) => s.trim()),
    );
  });

  it('does not consume the next verse chord row when instrumental text has no blank separator', () => {
    const intro = 'Intro : G D..\n        C G..';
    const verse = 'G D\nFirst words\nEm C\nNext words';
    expect(parseTextSubtitles(intro + '\n' + verse, 6).cues.map((c) => c.text)).toEqual([
      intro,
      verse,
    ]);
    expect(parseTextSubtitles('Int. G D..\n' + verse, 6).cues.map((c) => c.text)).toEqual([
      'Int. G D..',
      verse,
    ]);
  });

  it('preserves decorated chord-only instrumental rows without extracting or rewriting symbols', () => {
    const section = 'Instrumental : G\r\n  G -D/F# Em..\r\n  C D (G)\r\n  C-C D-D';
    const result = parseTextSubtitles(section, 4);
    expect(result.sourceText).toBe(section);
    expect(result.cues.map((c) => c.text)).toEqual([section.replaceAll('\r', '')]);
  });
  it('recognizes melody labels without treating lyric sentences beginning with music as headings', () => {
    for (const label of ['Melody', 'Melodi', 'Solo', 'Music']) {
      const intro = `${label} : G D..\n        C G..`;
      const verse = 'G D\nmusic brings us home\nEm C\nmelodi dalam hati';
      expect(parseTextSubtitles(intro + '\n\n' + verse, 6).cues.map((c) => c.text)).toEqual([
        intro,
        verse,
      ]);
    }
  });

  it('groups two pairs without extracting notes or changing the source', () => {
    const raw = first + '\n\n' + second + '\n\nReff :\n C G\nLast lyric';
    const result = parseTextSubtitles(raw, 12);
    expect(result.sourceText).toBe(raw);
    expect(result.cues.map((c) => c.text)).toEqual([first, second, 'Reff :', ' C G\nLast lyric']);
    expect(result.cues.every((c) => c.textBlock && c.chords.length === 0)).toBe(true);
    expect(result.cues.at(-1)!.end).toBe(12);
  });
  it('uses four fixed-column rows in one bounded block without wrapping', () => {
    const cue = parseTextSubtitles(first, 4).cues[0];
    const original = structuredClone(cue);
    const layout = overlayLayout(newProject(), cue, 720, 1280, (text, size, _weight, mono) => {
      expect(mono).toBe(true);
      return Array.from(text).length * size * 0.6;
    });
    expect(layout.rows).toHaveLength(4);
    expect(new Set(layout.rows.map((r) => r.x)).size).toBe(1);
    expect(layout.rows[0].text).toBe(first.split('\n')[0]);
    expect(layout.rows[2].text).toBe('Am      Em');
    expect(layout.rows.every((r) => r.chords.length === 0)).toBe(true);
    expect(cue).toEqual(original);
    expect(layout.box.y).toBeGreaterThan(0);
  });
  it('keeps two pairs together across blank, nonbreaking-space and CRLF separators', () => {
    const raw =
      'C                 G\r\nFirst words\r\n\u00a0\r\n\r\nAm                F\r\nNext words\r\n\r\nF C\r\nLast words';
    const result = parseTextSubtitles(raw, 6);
    expect(result.sourceText).toBe(raw);
    expect(result.cues.map((c) => c.text)).toEqual([
      'C                 G\nFirst words\nAm                F\nNext words',
      'F C\nLast words',
    ]);
  });
  it('aligns whole blocks against spoken words without replacing text or creating chord events', () => {
    const cue = parseTextSubtitles('C G\nFirst words\nAm Em\nLast words', 6).cues[0];
    const result = alignWords(
      [cue],
      [
        { text: 'First', start: 1, end: 1.4 },
        { text: 'words', start: 1.5, end: 2 },
        { text: 'Last', start: 3, end: 3.4 },
        { text: 'words', start: 3.5, end: 4 },
      ],
    )[0];
    expect(result).toMatchObject({
      text: cue.text,
      textBlock: true,
      chords: [],
      start: 1,
      end: 4,
      timing: 'aligned',
      confidence: 1,
    });
  });
  it('splits only between pairs and refuses a merge exceeding four rows', () => {
    const cue = parseTextSubtitles(first, 4).cues[0],
      parts = splitCue(cue, 2)!;
    expect(parts.map((c) => c.text)).toEqual([
      first.split('\n').slice(0, 2).join('\n'),
      first.split('\n').slice(2).join('\n'),
    ]);
    expect(splitCue(parts[0], 1)).toBeNull();
    expect(mergeCues(...parts).text).toBe(first);
    expect(() => mergeCues(cue, { ...cue, id: 'next' })).toThrow('four text rows');
    expect(
      projectSchema.safeParse({ ...newProject(), cues: [{ ...cue, text: first + '\nfifth' }] })
        .success,
    ).toBe(false);
  });
  it('defaults new projects to text while retaining old project behavior and fresh block identities', () => {
    expect(newProject().subtitleMode).toBe('text');
    expect(projectSchema.parse({ ...newProject(), subtitleMode: undefined }).subtitleMode).toBe(
      'chords',
    );
    const old = parseLyrics('One line', 4).cues;
    old[0].timing = 'manual';
    const next = parseTextSubtitles('One line', 4).cues;
    expect(reconcileCues(old, next)[0]).toEqual(next[0]);
    expect(projectSchema.parse({ ...newProject(), cues: next }).cues[0].textBlock).toBe(true);
  });
});
