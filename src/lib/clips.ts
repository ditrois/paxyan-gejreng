import type { Clip, Cue } from './project';

export const OUTPUT_FPS = 30;
export const MIN_CLIP = 1 / OUTPUT_FPS;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Source timestamps stay in seconds, including VFR input; cuts never rewrite cue anchors. */
export function clipSegments(clips: Clip[]) {
  let cursor = 0;
  return clips.map((clip, index) => {
    const outputStart = cursor;
    cursor += clip.end - clip.start;
    return { clip, index, outputStart, outputEnd: cursor, length: clip.end - clip.start };
  });
}
export type Segment = ReturnType<typeof clipSegments>[number];

export function trimClip(
  clip: Clip,
  edge: 'start' | 'end',
  at: number,
  sourceDuration: number,
  snap = true,
): Clip {
  if (!Number.isFinite(at)) return clip;
  const value = snap ? Math.round(at * OUTPUT_FPS) / OUTPUT_FPS : at;
  const minimum = Math.min(MIN_CLIP, clip.end - clip.start);
  const bound =
    edge === 'start'
      ? clamp(value, 0, clip.end - minimum)
      : clamp(value, clip.start + minimum, sourceDuration);
  return Math.abs(bound - clip[edge]) < 1e-9 ? clip : { ...clip, [edge]: bound };
}

/** Destination is the final index after removal, rather than a potentially stale DOM index. */
export function reorderClips(clips: Clip[], clipId: string, destination: number): Clip[] {
  const from = clips.findIndex((c) => c.id === clipId);
  if (from < 0 || !Number.isFinite(destination)) return clips;
  const to = clamp(Math.round(destination), 0, clips.length - 1);
  if (from === to) return clips;
  const result = [...clips];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

/** Project visible cue instances without duplicating or mutating the saved source cues. */
export function cuesForSegments(segments: Segment[], cues: Cue[]) {
  return segments.flatMap(({ clip, outputStart }) =>
    cues.flatMap((cue) => {
      const sourceStart = Math.max(clip.start, cue.start);
      const sourceEnd = Math.min(clip.end, cue.end);
      if (sourceStart >= sourceEnd - 1e-9) return [];
      return [
        {
          key: `${clip.id}:${cue.id}`,
          clipId: clip.id,
          cue,
          start: outputStart + sourceStart - clip.start,
          end: outputStart + sourceEnd - clip.start,
          chords: cue.chords
            .filter((ch) => ch.at >= sourceStart && ch.at < sourceEnd)
            .map((ch) => ({ ...ch, at: outputStart + ch.at - clip.start })),
        },
      ];
    }),
  );
}

/** Include the exact cut, shorten the last sample, and never request a frame beyond it. */
export function* clipFrames(segment: Segment) {
  const { clip, outputStart, length } = segment;
  const count = Math.max(1, Math.ceil(length * OUTPUT_FPS - 1e-8));
  for (let n = 0; n < count; n++) {
    const local = n / OUTPUT_FPS;
    yield {
      sourceTime: clip.start + local,
      outputTime: outputStart + local,
      duration: Math.min(1 / OUTPUT_FPS, length - local),
    };
  }
}

export function lastClipSample(clip: Clip) {
  const count = Math.max(1, Math.ceil((clip.end - clip.start) * OUTPUT_FPS - 1e-8));
  return clip.start + Math.max(0, count - 1) / OUTPUT_FPS;
}
