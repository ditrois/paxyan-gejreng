import { z } from 'zod';
import { projectSchema } from './project';
import { contextSchema } from './jobs';
export interface MediaInfo {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  peaks: number[];
  thumbnails: string[];
  introFrame?: string;
  rotation: number;
  audio: { sampleRate: number; channels: number; codec: string } | null;
}
const format = z.enum(['mp4', 'webm']);
export const workerRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inspect'), file: z.instanceof(File), context: contextSchema }),
  z.object({
    kind: z.literal('export'),
    file: z.instanceof(File),
    project: projectSchema,
    format,
    name: z.string().max(300),
    handle: z
      .custom<FileSystemFileHandle>(
        (v) => v !== null && typeof v === 'object' && 'createWritable' in v,
      )
      .optional(),
    context: contextSchema,
  }),
  z.object({ kind: z.literal('cancel'), context: contextSchema }),
]);
export type WorkerRequest = z.infer<typeof workerRequestSchema>;
const stage = z.enum([
  'prepare',
  'decode',
  'model',
  'inference',
  'encode',
  'finalize',
  'storage',
  'complete',
]);
const envelope = { context: contextSchema, stage };
const info = z.object({
  duration: z.number().positive().max(600),
  width: z.number().positive(),
  height: z.number().positive(),
  hasAudio: z.boolean(),
  peaks: z.array(z.number().min(0).max(1)).max(30000),
  thumbnails: z
    .array(
      z
        .string()
        .max(200_000)
        .regex(/^data:image\/jpeg;base64,/),
    )
    .max(3),
  rotation: z.number().finite(),
  introFrame: z
    .string()
    .max(3_000_000)
    .regex(/^data:image\/jpeg;base64,/)
    .optional(),
  audio: z
    .object({
      sampleRate: z.number().positive(),
      channels: z.number().int().min(1).max(2),
      codec: z.string().max(50),
    })
    .nullable(),
});
export const workerResultSchema = z.discriminatedUnion('kind', [
  z.object({
    ...envelope,
    kind: z.literal('progress'),
    message: z.string().max(300),
    progress: z.number().min(0).max(1),
  }),
  z.object({ ...envelope, kind: z.literal('info'), info }),
  z
    .object({
      ...envelope,
      kind: z.literal('complete'),
      file: z.instanceof(File).optional(),
      saved: z.boolean(),
      retained: z.boolean().optional(),
    })
    .refine(
      (value) => value.saved || !!value.file,
      'A completed download needs its finalized file.',
    ),
  z.object({ ...envelope, kind: z.literal('error'), message: z.string().max(1000) }),
]);
export type WorkerResult = z.infer<typeof workerResultSchema>;
export const alignRequestSchema = z.object({
  file: z.instanceof(File),
  cues: projectSchema.shape.cues,
  gpu: z.boolean(),
  context: contextSchema,
});
export type AlignRequest = z.infer<typeof alignRequestSchema>;
export const alignResultSchema = z.discriminatedUnion('kind', [
  z.object({
    ...envelope,
    kind: z.literal('progress'),
    message: z.string().max(300),
    progress: z.number().min(0).max(1),
  }),
  z.object({ ...envelope, kind: z.literal('error'), message: z.string().max(1000) }),
  z.object({
    ...envelope,
    kind: z.literal('complete'),
    cues: projectSchema.shape.cues,
    note: z.string().max(300).optional(),
  }),
]);
