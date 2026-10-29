import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { clipSegments, MIN_CLIP } from './clips';

const time = z
  .number()
  .finite()
  .min(0)
  .max(24 * 3600);
const chordSchema = z.object({
  id: z.string().max(100),
  symbol: z.string().max(40),
  offset: z.number().int().min(0),
  at: time,
});
const cueSchema = z
  .object({
    id: z.string().max(100),
    text: z.string().max(4000),
    textBlock: z.boolean().optional(),
    start: time,
    end: time,
    chords: z.array(chordSchema).max(200),
    timing: z.enum(['estimate', 'aligned', 'manual']).default('estimate'),
    confidence: z.number().min(0).max(1).default(0),
    section: z.string().max(160).default(''),
  })
  .refine((c) => c.end > c.start, 'Cue end must follow its start')
  .refine(
    (c) => !c.textBlock || (!c.chords.length && c.text.split(/\r\n|\r|\n/).length <= 4),
    'A plain subtitle has at most four text rows and no separate chord events',
  )
  .refine(
    (c) => c.chords.every((ch) => ch.offset <= Array.from(c.text).length),
    'Chord anchor is outside the lyric',
  );

export const projectSchema = z
  .object({
    version: z.literal(1),
    id: z.string().max(100),
    name: z.string().min(1).max(160),
    revision: z.number().int().min(0).max(1_000_000_000).default(0),
    song: z
      .object({
        title: z.string().max(160),
        artist: z.string().max(160).default(''),
        key: z.string().max(40),
        capo: z.number().int().min(0).max(24),
        show: z.boolean(),
      })
      .default({ title: '', artist: '', key: '', capo: 0, show: true }),
    intro: z.object({ enabled: z.boolean() }).default({ enabled: false }),
    source: z
      .object({
        name: z.string().max(500),
        size: z.number().int().positive(),
        lastModified: z.number().finite(),
        fingerprint: z.string().max(100),
        duration: time,
        width: z.number().positive().max(16384),
        height: z.number().positive().max(16384),
        rotation: z.number().finite().default(0),
      })
      .nullable(),
    lyrics: z.string().max(100_000),
    subtitleMode: z.enum(['text', 'chords']).default('chords'),
    originalProject: z.string().max(8_000_000).optional(),
    cues: z.array(cueSchema).max(1500),
    clips: z
      .array(
        z
          .object({ id: z.string().max(100), start: time, end: time })
          .refine((c) => c.end > c.start, 'Clip end must follow its start'),
      )
      .max(500),
    style: z.object({
      fontSize: z.number().min(16).max(64),
      textColor: z.string().regex(/^#[0-9a-f]{6}$/i),
      chordColor: z.string().regex(/^#[0-9a-f]{6}$/i),
      background: z.number().min(0).max(1),
      bottom: z.number().min(12).max(180),
      stroke: z.number().min(0).max(4).default(1),
    }),
    aspect: z.enum(['16:9', '9:16', '1:1']),
    fit: z.enum(['contain', 'cover']),
    framing: z
      .object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        zoom: z.number().min(1).max(3),
      })
      .default({ x: 0.5, y: 0.5, zoom: 1 }),
    resolution: z.union([z.literal(720), z.literal(1080)]),
    exportQuality: z.enum(['small', 'balanced', 'high']).default('balanced'),
    audio: z.object({
      volume: z.number().min(0).max(1),
      muted: z.boolean(),
      fadeIn: z.number().min(0).max(10),
      fadeOut: z.number().min(0).max(10),
    }),
  })
  .superRefine((p, ctx) => {
    if (
      p.cues.reduce((sum, c) => sum + Array.from(c.text).length, 0) > 100_000 ||
      p.cues.reduce((sum, c) => sum + c.chords.length, 0) > 20_000
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'Split this project into smaller takes (maximum 100,000 lyric characters and 20,000 chord events).',
      });
    if (p.source && p.clips.some((c) => c.end > p.source!.duration + 0.05))
      ctx.addIssue({ code: 'custom', message: 'A clip exceeds the source video' });
    if (p.source && p.cues.some((c) => c.end > p.source!.duration + 0.05))
      ctx.addIssue({ code: 'custom', message: 'A cue exceeds the source video' });
    if (p.source && p.cues.some((c) => c.chords.some((ch) => ch.at > p.source!.duration)))
      ctx.addIssue({ code: 'custom', message: 'A chord exceeds the source video' });
    const ids = [
      ...p.clips.map((c) => c.id),
      ...p.cues.flatMap((c) => [c.id, ...c.chords.map((ch) => ch.id)]),
    ];
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Project contains duplicate item IDs' });
  });

export type Project = z.infer<typeof projectSchema>;
export type Cue = Project['cues'][number];
export type Clip = Project['clips'][number];
export const id = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
export function newProject(): Project {
  return {
    version: 1,
    id: id(),
    name: 'Untitled session',
    revision: 0,
    song: { title: '', artist: '', key: '', capo: 0, show: true },
    intro: { enabled: false },
    source: null,
    lyrics: '',
    subtitleMode: 'text',
    cues: [],
    clips: [],
    style: {
      fontSize: 30,
      textColor: '#ffffff',
      chordColor: '#d7f78b',
      background: 0.65,
      bottom: 38,
      stroke: 1,
    },
    aspect: '16:9',
    fit: 'contain',
    framing: { x: 0.5, y: 0.5, zoom: 1 },
    resolution: 720,
    exportQuality: 'balanced',
    audio: { volume: 1, muted: false, fadeIn: 0, fadeOut: 0 },
  };
}
export const duration = (clips: Clip[]) => clips.reduce((sum, c) => sum + (c.end - c.start), 0);
export const INTRO_SECONDS = 10;
export const introDuration = (p: Pick<Project, 'intro' | 'clips'>) =>
  p.intro.enabled && p.clips.length ? INTRO_SECONDS : 0;
export const outputDuration = (p: Pick<Project, 'intro' | 'clips'>) =>
  introDuration(p) + duration(p.clips);
export const editedSegments = (p: Pick<Project, 'intro' | 'clips'>) =>
  clipSegments(p.clips).map((s) => ({
    ...s,
    outputStart: s.outputStart + introDuration(p),
    outputEnd: s.outputEnd + introDuration(p),
  }));
export const introFrameTime = (seconds: number) =>
  seconds > 20 ? 20 : Math.max(0, seconds - 0.001);
export function locate(clips: Clip[], outputTime: number) {
  for (const { clip, index, length, outputStart, outputEnd } of clipSegments(clips)) {
    // Fractional source subtraction may put an exact cut a few ULPs after its output time.
    if (outputTime < outputEnd - 1e-9 || index === clips.length - 1) {
      return {
        index,
        clip,
        sourceTime: clip.start + Math.max(0, Math.min(length, outputTime - outputStart)),
        outputStart,
      };
    }
  }
  return null;
}
export function splitAt(clips: Clip[], at: number): Clip[] {
  const hit = locate(clips, at);
  if (
    !hit ||
    clips.length >= 500 ||
    hit.sourceTime - hit.clip.start < MIN_CLIP - 1e-9 ||
    hit.clip.end - hit.sourceTime < MIN_CLIP - 1e-9
  )
    return clips;
  return clips.flatMap((c, i) =>
    i === hit.index
      ? [
          { ...c, end: hit.sourceTime },
          { id: id(), start: hit.sourceTime, end: c.end },
        ]
      : [c],
  );
}
export function dimensions(p: Project) {
  const ratio = p.aspect === '16:9' ? 16 / 9 : p.aspect === '9:16' ? 9 / 16 : 1;
  const height = p.aspect === '9:16' ? Math.round((p.resolution * 16) / 9 / 2) * 2 : p.resolution;
  return { width: Math.round((height * ratio) / 2) * 2, height };
}
export function gainAt(p: Project, t: number) {
  t -= introDuration(p);
  if (t < 0) return 0;
  const total = duration(p.clips);
  return p.audio.muted
    ? 0
    : p.audio.volume *
        Math.min(
          1,
          p.audio.fadeIn ? t / p.audio.fadeIn : 1,
          p.audio.fadeOut ? (total - t) / p.audio.fadeOut : 1,
        );
}
export const formatTime = (t: number) =>
  `${Math.floor(Math.max(0, t) / 60)
    .toString()
    .padStart(2, '0')}:${Math.floor(Math.max(0, t) % 60)
    .toString()
    .padStart(2, '0')}`;
export async function fingerprint(file: File) {
  // Streaming identity check detects changes anywhere in the source without a full-file RAM copy.
  const hash = sha256.create();
  const reader = file.stream().getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
    }
    return Array.from(hash.digest())
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');
  } finally {
    reader.releaseLock();
  }
}
export async function readProject(file: File) {
  if (file.size > 10_000_000) throw new Error('Project file is too large (maximum 10 MB).');
  return projectSchema.parse(JSON.parse(await file.text()));
}
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
