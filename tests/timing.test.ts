import { beforeEach, describe, expect, it } from 'vitest';
import { newProject, projectSchema, type Cue } from '../src/lib/project';
import { parseLyrics, parseTextSubtitles } from '../src/lib/lyrics';
import { useEditor } from '../src/lib/store';
import {
  joinCueTimings,
  mergeCues,
  MIN_CUE,
  outputTimeForSource,
  retimeCue,
  shiftSubtitleTimings,
  splitCue,
} from '../src/lib/timing';

const blocks = () =>
  parseTextSubtitles('C G\nFirst\nAm Em\nMore\nF C\nSecond\nDm G\nNext\nAm Em\nThird\nF C\nLast', 9)
    .cues;
const times = (cues: Cue[]) => cues.map((c) => [c.start, c.end]);
function continuous(cues: Cue[], seconds: number) {
  expect(cues[0].start).toBe(0);
  expect(cues.at(-1)!.end).toBe(seconds);
  for (let i = 0; i < cues.length; i++) {
    expect(cues[i].end).toBeGreaterThan(cues[i].start);
    if (i) expect(cues[i].start).toBe(cues[i - 1].end);
  }
  // Every boundary belongs to exactly the following block, including when a
  // neighbor was reduced to its minimum length. No overlap or uncovered time.
  for (const at of cues.flatMap((c) => [c.start, (c.start + c.end) / 2]))
    expect(cues.filter((c) => at >= c.start && at < c.end)).toHaveLength(1);
}

describe('joined subtitle timing', () => {
  it('moves an interior block and both neighbors without changing text, order or its length', () => {
    const cues = blocks();
    const result = retimeCue(cues, cues[1].id, 'move', 4, 9);
    expect(times(result)).toEqual([
      [0, 4],
      [4, 7],
      [7, 9],
    ]);
    expect(result.map((c) => [c.id, c.text, c.chords])).toEqual(
      cues.map((c) => [c.id, c.text, c.chords]),
    );
    expect(result.every((c) => c.timing === 'manual' && c.confidence === 1)).toBe(true);
    expect(times(cues)).toEqual([
      [0, 3],
      [3, 6],
      [6, 9],
    ]);
    continuous(result, 9);
  });
  it('resizes either shared edge in both directions and clamps before any block disappears', () => {
    const cues = blocks();
    for (const [edge, at, expected] of [
      [
        'start',
        2,
        [
          [0, 2],
          [2, 6],
          [6, 9],
        ],
      ],
      [
        'start',
        4,
        [
          [0, 4],
          [4, 6],
          [6, 9],
        ],
      ],
      [
        'end',
        5,
        [
          [0, 3],
          [3, 5],
          [5, 9],
        ],
      ],
      [
        'end',
        7,
        [
          [0, 3],
          [3, 7],
          [7, 9],
        ],
      ],
    ] as const) {
      const result = retimeCue(cues, cues[1].id, edge, at, 9);
      expect(times(result)).toEqual(expected);
      continuous(result, 9);
    }
    for (const edge of ['move', 'start', 'end'] as const)
      for (const at of [-100, 100]) {
        const result = retimeCue(cues, cues[1].id, edge, at, 9);
        continuous(result, 9);
        expect(Math.min(...result.map((c) => c.end - c.start))).toBeCloseTo(MIN_CUE);
      }
  });
  it('holds the outer edges fixed, including a single-subtitle project and no-op edits', () => {
    const cues = blocks();
    expect(retimeCue(cues, cues[0].id, 'start', 2, 9)).toBe(cues);
    expect(retimeCue(cues, cues[2].id, 'end', 7, 9)).toBe(cues);
    expect(retimeCue(cues, cues[1].id, 'move', 3, 9)).toBe(cues);
    expect(times(retimeCue(cues, cues[0].id, 'move', 1, 9))).toEqual([
      [0, 4],
      [4, 6],
      [6, 9],
    ]);
    expect(times(retimeCue(cues, cues[2].id, 'move', 7, 9))).toEqual([
      [0, 3],
      [3, 7],
      [7, 9],
    ]);
    const single = parseTextSubtitles('C G\nOnly', 9).cues;
    for (const edge of ['move', 'start', 'end'] as const)
      expect(retimeCue(single, single[0].id, edge, 4, 9)).toBe(single);
    expect(shiftSubtitleTimings(single, 2, 9).applied).toBe(0);
  });
  it('shifts interior boundaries together while pinning both source edges', () => {
    const cues = blocks();
    const shifted = shiftSubtitleTimings(cues, 1, 9);
    expect(shifted.applied).toBe(1);
    expect(times(shifted.cues)).toEqual([
      [0, 4],
      [4, 7],
      [7, 9],
    ]);
    for (const delta of [-100, 100]) continuous(shiftSubtitleTimings(cues, delta, 9).cues, 9);
  });
  it('repairs old gaps, overlaps and unordered times in text order, retaining an idempotent original backup', () => {
    const old = newProject();
    old.source = {
      name: 'x',
      size: 1,
      lastModified: 0,
      fingerprint: 'x',
      duration: 9,
      width: 640,
      height: 360,
      rotation: 0,
    };
    old.cues = blocks();
    old.cues[0].start = 0.2;
    old.cues[0].end = 1;
    old.cues[1].start = 2;
    old.cues[1].end = 8;
    old.cues[2].start = 5;
    old.cues[2].end = 7;
    old.cues.forEach((c) => {
      c.timing = 'manual';
    });
    useEditor.getState().replace(old);
    const repaired = useEditor.getState().project;
    expect(times(repaired.cues)).toEqual([
      [0, 2],
      [2, 5],
      [5, 9],
    ]);
    expect(JSON.parse(repaired.originalProject!)).toEqual(old);
    useEditor.getState().replace(repaired);
    expect(useEditor.getState().project).toEqual(repaired);
    const backwards = structuredClone(old.cues);
    backwards[2].start = 1;
    continuous(joinCueTimings(backwards, 9), 9);
  });
  it('keeps very short sources valid and repeated extreme edits continuous', () => {
    const cues = blocks();
    continuous(joinCueTimings(cues, 0.03), 0.03);
    let result = cues;
    for (let i = 0; i < 300; i++) {
      result = retimeCue(
        result,
        result[i % 3].id,
        (['move', 'start', 'end'] as const)[i % 3],
        ((i * 13) % 101) / 10,
        9,
      );
      continuous(result, 9);
    }
  });
  it('applies the invariant to alignment/results as well as manual edits and undoes both neighbors together', () => {
    const project = newProject();
    project.source = {
      name: 'x',
      size: 1,
      lastModified: 0,
      fingerprint: 'x',
      duration: 9,
      width: 640,
      height: 360,
      rotation: 0,
    };
    project.cues = blocks();
    const editor = useEditor.getState();
    editor.replace(project);
    editor.beginGesture();
    for (const at of [3.2, 3.5, 4])
      editor.edit((p) => {
        p.cues = retimeCue(project.cues, project.cues[1].id, 'move', at, 9);
      });
    editor.endGesture();
    expect(useEditor.getState().past).toHaveLength(1);
    const after = useEditor.getState().project.cues;
    editor.undo();
    expect(useEditor.getState().project.cues).toEqual(project.cues);
    editor.redo();
    expect(useEditor.getState().project.cues).toEqual(after);
    editor.edit((p) => {
      p.cues[0].end = 2;
      p.cues[1].start = 4;
    });
    continuous(useEditor.getState().project.cues, 9);
  });
});

describe('source timing operations', () => {
  it('splits Unicode text and preserves all chord events and valid anchors', () => {
    const cue = parseLyrics('[C]🎸 hello [G]world', 4).cues[0];
    const parts = splitCue(cue, 2)!;
    expect(parts.map((c) => c.text)).toEqual(['🎸 hello', 'world']);
    expect(parts[0].end).toBe(2);
    expect(parts[1].start).toBe(2);
    expect(
      parts
        .flatMap((c) => c.chords)
        .map((c) => c.id)
        .sort(),
    ).toEqual(cue.chords.map((c) => c.id).sort());
    expect(parts[1].chords[0].offset).toBe(0);
    expect(mergeCues(...parts).text).toBe(cue.text);
    expect(splitCue(cue, 4)).toBeNull();
  });
  it('supports chord-only splits without losing events', () => {
    const cue = parseLyrics('[C][G]', 4).cues[0];
    cue.chords[1].at = 3;
    const parts = splitCue(cue, 2)!;
    expect(parts[0].text).toBe('');
    expect(parts[1].chords[0].symbol).toBe('G');
    expect(parts[0].end).toBe(parts[1].start);
  });
  it('maps back to edited playback without conflating repeated or removed source ranges', () => {
    const clips = [
      { id: 'a', start: 5, end: 8 },
      { id: 'b', start: 1, end: 4 },
    ];
    expect(outputTimeForSource(clips, 2)).toBe(4);
    expect(outputTimeForSource(clips, 6)).toBe(1);
    expect(outputTimeForSource(clips, 4.5)).toBe(0);
  });
  it('rejects chord times outside the source when reopening a project', () => {
    const p = newProject();
    p.cues = parseLyrics('[C]One', 4).cues;
    p.source = {
      name: 'x',
      size: 2,
      lastModified: 0,
      fingerprint: 'hash',
      duration: 4,
      width: 640,
      height: 360,
      rotation: 0,
    };
    p.cues[0].chords[0].at = 9;
    expect(projectSchema.safeParse(p).success).toBe(false);
  });
});

describe('gesture history', () => {
  beforeEach(() => useEditor.getState().replace(newProject()));
  it('treats all pointer updates as one undoable command, with redo', () => {
    const editor = useEditor.getState();
    editor.beginGesture();
    for (let i = 0; i < 50; i++)
      useEditor.getState().edit((p) => {
        p.style.bottom = 50 + i;
      });
    expect(useEditor.getState().past).toHaveLength(0);
    editor.endGesture();
    expect(useEditor.getState().past).toHaveLength(1);
    editor.undo();
    expect(useEditor.getState().project.style.bottom).toBe(38);
    editor.redo();
    expect(useEditor.getState().project.style.bottom).toBe(99);
  });
  it('cancels transient edits without losing the existing redo stack', () => {
    const editor = useEditor.getState();
    editor.edit((p) => {
      p.name = 'Saved edit';
    });
    editor.undo();
    editor.beginGesture();
    editor.edit((p) => {
      p.name = 'Transient';
    });
    editor.cancelGesture();
    expect(useEditor.getState().project.name).toBe('Untitled session');
    expect(useEditor.getState().past).toHaveLength(0);
    editor.redo();
    expect(useEditor.getState().project.name).toBe('Saved edit');
  });
  it('commits focused edits before undo and discards no-op history', () => {
    const editor = useEditor.getState();
    editor.edit(() => {});
    expect(useEditor.getState().past).toHaveLength(0);
    editor.beginGesture();
    editor.edit((p) => {
      p.name = 'Live typing';
    });
    editor.undo();
    expect(useEditor.getState().gesture).toBeNull();
    expect(useEditor.getState().project.name).toBe('Untitled session');
    editor.redo();
    expect(useEditor.getState().project.name).toBe('Live typing');
  });
});
