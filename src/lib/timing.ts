import { id, type Cue, type Clip } from './project';

export const MIN_CUE = 0.04;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const manual = (cue: Cue): Cue => ({ ...cue, timing: 'manual', confidence: 1 });

export function moveCue(cue: Cue, delta: number, sourceDuration: number): Cue {
  const earliest = Math.min(cue.start, ...cue.chords.map((c) => c.at));
  const latest = Math.max(cue.end, ...cue.chords.map((c) => c.at));
  const applied = clamp(delta, -earliest, sourceDuration - latest);
  if (Math.abs(applied) < 1e-9) return cue;
  return manual({
    ...cue,
    start: cue.start + applied,
    end: cue.end + applied,
    chords: cue.chords.map((c) => ({ ...c, at: c.at + applied })),
  });
}
export function resizeCue(
  cue: Cue,
  edge: 'start' | 'end',
  at: number,
  sourceDuration: number,
): Cue {
  const result = {
    ...cue,
    [edge]:
      edge === 'start'
        ? clamp(at, 0, cue.end - Math.min(MIN_CUE, cue.end - cue.start))
        : clamp(at, cue.start + Math.min(MIN_CUE, cue.end - cue.start), sourceDuration),
  };
  return Math.abs(result[edge] - cue[edge]) < 1e-9 ? cue : manual(result);
}
export function shiftCues(cues: Cue[], delta: number, sourceDuration: number) {
  if (!cues.length) return { cues, applied: 0 };
  const earliest = Math.min(...cues.flatMap((c) => [c.start, ...c.chords.map((ch) => ch.at)]));
  const latest = Math.max(...cues.flatMap((c) => [c.end, ...c.chords.map((ch) => ch.at)]));
  const applied = clamp(delta, -earliest, sourceDuration - latest);
  return {
    applied,
    cues: applied === 0 ? cues : cues.map((c) => moveCue(c, applied, sourceDuration)),
  };
}
export function splitCue(cue: Cue, at: number): [Cue, Cue] | null {
  if (at <= cue.start + MIN_CUE || at >= cue.end - MIN_CUE) return null;
  if (cue.textBlock) {
    const lines = cue.text.split('\n');
    if (lines.length !== 4) return null;
    return [
      manual({ ...cue, text: lines.slice(0, 2).join('\n'), end: at }),
      manual({ ...cue, id: id(), text: lines.slice(2).join('\n'), start: at }),
    ];
  }
  const chars = Array.from(cue.text);
  const target = Math.round(((at - cue.start) / (cue.end - cue.start)) * chars.length);
  const spaces = chars
    .map((c, i) => (/\s/.test(c) ? i : -1))
    .filter((i) => i > 0 && i < chars.length - 1);
  const cut = spaces.length
    ? spaces.reduce((a, b) => (Math.abs(a - target) <= Math.abs(b - target) ? a : b))
    : target;
  if (chars.length && (cut <= 0 || cut >= chars.length)) return null;
  const left = chars.slice(0, cut).join('').trimEnd();
  const rawRight = chars.slice(cut).join('');
  const right = rawRight.trimStart();
  const rightOffset = cut + Array.from(rawRight).length - Array.from(right).length;
  const earlier = cue.chords
    .filter((c) => c.at < at)
    .map((c) => ({ ...c, offset: Math.min(c.offset, Array.from(left).length) }));
  const later = cue.chords
    .filter((c) => c.at >= at)
    .map((c) => ({ ...c, offset: clamp(c.offset - rightOffset, 0, Array.from(right).length) }));
  return [
    manual({ ...cue, text: left, end: at, chords: earlier }),
    manual({ ...cue, id: id(), text: right, start: at, chords: later }),
  ];
}
export function mergeCues(a: Cue, b: Cue): Cue {
  if (a.textBlock || b.textBlock) {
    if (!a.textBlock || !b.textBlock || (a.text + '\n' + b.text).split('\n').length > 4)
      throw new Error('Keep plain subtitles to four text rows. Split a block before merging.');
    return manual({
      ...a,
      text: a.text + '\n' + b.text,
      start: Math.min(a.start, b.start),
      end: Math.max(a.end, b.end),
      chords: [],
    });
  }
  const join = a.text && b.text ? ' ' : '';
  const offset = Array.from(a.text + join).length;
  return manual({
    ...a,
    text: a.text + join + b.text,
    start: Math.min(a.start, b.start),
    end: Math.max(a.end, b.end),
    chords: [...a.chords, ...b.chords.map((c) => ({ ...c, offset: c.offset + offset }))],
  });
}
export function overlappingCues(cues: Cue[]) {
  const ids = new Set<string>();
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end - 0.001; j++) {
      ids.add(sorted[i].id);
      ids.add(sorted[j].id);
    }
  return ids;
}
export function outputTimeForSource(clips: Clip[], sourceTime: number) {
  let cursor = 0;
  for (const clip of clips) {
    if (sourceTime >= clip.start && sourceTime < clip.end) return cursor + sourceTime - clip.start;
    cursor += clip.end - clip.start;
  }
  return 0;
}
