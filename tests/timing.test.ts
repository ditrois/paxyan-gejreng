import { beforeEach, describe, expect, it } from 'vitest';
import { newProject, projectSchema } from '../src/lib/project';
import { parseLyrics } from '../src/lib/lyrics';
import { useEditor } from '../src/lib/store';
import {
  mergeCues,
  moveCue,
  outputTimeForSource,
  overlappingCues,
  resizeCue,
  shiftCues,
  splitCue,
} from '../src/lib/timing';

describe('source timing operations', () => {
  it('keeps review status when movement or resizing cannot change a boundary', () => {
    const cue = parseLyrics('[C]One line', 4).cues[0];
    expect(moveCue(cue, 0.5, 4)).toBe(cue);
    expect(moveCue(cue, -0.5, 4)).toBe(cue);
    expect(resizeCue(cue, 'start', -1, 4)).toBe(cue);
    expect(resizeCue(cue, 'end', 8, 4)).toBe(cue);
    expect(cue.timing).toBe('estimate');
  });
  it('moves a complete cue while keeping independent chord offsets and source bounds', () => {
    const cue = parseLyrics('[C]Hello [G]world', 4).cues[0];
    cue.start = 1;
    cue.end = 4;
    cue.chords[0].at = 0.5;
    const moved = moveCue(cue, -5, 10);
    expect(moved.start).toBe(0.5);
    expect(moved.end).toBe(3.5);
    expect(moved.chords[0].at).toBe(0);
    expect(moved.timing).toBe('manual');
    expect(cue.start).toBe(1);
    const right = moveCue(cue, 20, 10);
    expect(right.end).toBe(10);
    expect(right.end - right.start).toBe(3);
  });
  it('prevents reversed intervals when resizing without moving independently timed chords', () => {
    const cue = parseLyrics('[C]Hello world', 4).cues[0];
    expect(resizeCue(cue, 'start', 9, 10).start).toBeCloseTo(3.96);
    expect(resizeCue(cue, 'end', -3, 10).end).toBeCloseTo(0.04);
    expect(resizeCue(cue, 'start', 2, 10).chords[0].at).toBe(0);
  });
  it('clamps one uniform global offset while preserving gaps and chord relationships', () => {
    const cues = parseLyrics('[C]One line\n[G]Next line', 8).cues.map((c) => moveCue(c, 1, 12));
    const result = shiftCues(cues, 20, 12);
    expect(result.applied).toBe(3);
    expect(result.cues[1].end).toBe(12);
    expect(result.cues[1].start - result.cues[0].start).toBe(4);
    expect(shiftCues(cues, -20, 12).applied).toBe(-1);
  });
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
  it('supports chord-only splits and detects overlapping lines for review', () => {
    const cue = parseLyrics('[C][G]', 4).cues[0];
    cue.chords[1].at = 3;
    const parts = splitCue(cue, 2)!;
    expect(parts[0].text).toBe('');
    expect(parts[1].chords[0].symbol).toBe('G');
    expect(overlappingCues([parts[0], { ...parts[1], start: 1.5 }]).size).toBe(2);
    expect(overlappingCues(parts).size).toBe(0);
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
