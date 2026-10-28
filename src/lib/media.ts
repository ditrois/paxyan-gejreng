import { dimensions, type Project } from './project';
export type Format = 'mp4' | 'webm';
export interface MediaInfo {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  peaks: number[];
}
export type WorkerRequest =
  | { kind: 'inspect'; file: File }
  | { kind: 'export'; file: File; project: Project; format: Format; handle?: FileSystemFileHandle }
  | { kind: 'cancel' };
export type WorkerResult =
  | { kind: 'progress'; message: string; progress: number }
  | { kind: 'info'; info: MediaInfo }
  | { kind: 'complete'; file?: File; saved: boolean }
  | { kind: 'error'; message: string };
export const mediaWorker = () =>
  new Worker(new URL('../workers/media.worker.ts', import.meta.url), { type: 'module' });

export async function exportSupport(
  project: Project,
  hasAudio: boolean,
): Promise<Record<Format, boolean>> {
  const { canEncodeVideo, canEncodeAudio } = await import('mediabunny');
  const { width, height } = dimensions(project);
  if (!('VideoEncoder' in window) || !('OffscreenCanvas' in window))
    return { mp4: false, webm: false };
  const checks = await Promise.all([
    canEncodeVideo('avc', { width, height, bitrate: 4_000_000 }),
    canEncodeVideo('vp9', { width, height, bitrate: 4_000_000 }),
    hasAudio
      ? canEncodeAudio('aac', { sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })
      : true,
    hasAudio
      ? canEncodeAudio('opus', { sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })
      : true,
  ]);
  return { mp4: checks[0] && checks[2], webm: checks[1] && checks[3] };
}
