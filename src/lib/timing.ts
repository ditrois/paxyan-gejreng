import { id, type Cue, type Clip } from './project';

export const MIN_CUE = 0.04;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const manual = (cue: Cue): Cue => ({ ...cue, timing: 'manual', confidence: 1 });

/** One ordered partition of the source. Next starts own shared boundaries;
 * old gaps extend the preceding subtitle, and old overlaps shorten it. */
export function joinCueTimings(cues: Cue[], seconds: number): Cue[] {
  if (!cues.length || seconds <= 0) return cues;
  const minimum = Math.min(MIN_CUE, seconds / cues.length);
  const boundaries = [0];
  for (let i = 1; i < cues.length; i++)
    boundaries.push(
      clamp(cues[i].start, boundaries[i - 1] + minimum, seconds - (cues.length - i) * minimum),
    );
  boundaries.push(seconds);
  let changed = false;
  const joined = cues.map((cue, i) => {
    if (cue.start === boundaries[i] && cue.end === boundaries[i + 1]) return cue;
    changed = true;
    return { ...cue, start: boundaries[i], end: boundaries[i + 1] };
  });
  return changed ? joined : cues;
}

export type TimingEdge = 'move' | 'start' | 'end';

/** Edit shared boundaries from one snapshot, never accumulating drag deltas.
 * Interior moves retain length; outer blocks keep their source edge pinned. */
export function retimeCue(
  cues: Cue[],
  cueId: string,
  edge: TimingEdge,
  at: number,
  seconds: number,
): Cue[] {
  if (!Number.isFinite(at) || seconds <= 0) return cues;
  const joined = joinCueTimings(cues, seconds);
  const i = joined.findIndex((cue) => cue.id === cueId);
  if (i < 0) return joined;
  const cue = joined[i],
    previous = joined[i - 1],
    next = joined[i + 1];
  const minimum = Math.min(MIN_CUE, seconds / joined.length);
  const start = edge !== 'end' && !!previous;
  const end = edge !== 'start' && !!next;
  if (!start && !end) return joined;
  let low = -Infinity,
    high = Infinity;
  if (start) {
    low = previous.start + minimum - cue.start;
    if (!end) high = cue.end - minimum - cue.start;
  }
  if (end) {
    high = next.end - minimum - cue.end;
    if (!start) low = cue.start + minimum - cue.end;
  }
  const delta = clamp(at - (edge === 'end' ? cue.end : cue.start), low, high);
  if (Math.abs(delta) < 1e-9) return joined;
  const from = start ? cue.start + delta : cue.start;
  const to = end ? cue.end + delta : cue.end;
  return joined.map((item, index) => {
    if (index === i) return manual({ ...item, start: from, end: to });
    if (index === i - 1 && start) return manual({ ...item, end: from });
    if (index === i + 1 && end) return manual({ ...item, start: to });
    return item;
  });
}

/** Shift every interior boundary uniformly, holding the outer edges fixed. */
export function shiftSubtitleTimings(cues: Cue[], delta: number, seconds: number) {
  const joined = joinCueTimings(cues, seconds);
  if (joined.length < 2 || !Number.isFinite(delta) || seconds <= 0)
    return { cues: joined, applied: 0 };
  const minimum = Math.min(MIN_CUE, seconds / joined.length);
  const applied = clamp(delta, minimum - joined[0].end, seconds - joined.at(-1)!.start - minimum);
  return {
    applied,
    cues:
      Math.abs(applied) < 1e-9
        ? joined
        : joined.map((cue, i) =>
            manual({
              ...cue,
              start: i === 0 ? 0 : cue.start + applied,
              end: i === joined.length - 1 ? seconds : cue.end + applied,
            }),
          ),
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
export function outputTimeForSource(clips: Clip[], sourceTime: number) {
  let cursor = 0;
  for (const clip of clips) {
    if (sourceTime >= clip.start && sourceTime < clip.end) return cursor + sourceTime - clip.start;
    cursor += clip.end - clip.start;
  }
  return 0;
}
