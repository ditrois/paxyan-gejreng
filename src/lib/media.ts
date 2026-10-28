import { dimensions, type Project } from './project';
export type Format = 'mp4' | 'webm';
export type { MediaInfo, WorkerRequest, WorkerResult } from './worker-contracts';
import type { MediaInfo } from './worker-contracts';
export const mediaWorker = () =>
  new Worker(new URL('../workers/media.worker.ts', import.meta.url), { type: 'module' });

export async function exportSupport(
  project: Project,
  info: Pick<MediaInfo, 'hasAudio' | 'audio'>,
): Promise<Record<Format, boolean>> {
  const { canEncodeVideo, canEncodeAudio } = await import('mediabunny');
  const { width, height } = dimensions(project);
  if (!('VideoEncoder' in window) || !('OffscreenCanvas' in window))
    return { mp4: false, webm: false };
  const checks = await Promise.all([
    canEncodeVideo('avc', {
      width,
      height,
      bitrate: { small: 2_000_000, balanced: 4_000_000, high: 8_000_000 }[project.exportQuality],
    }),
    canEncodeVideo('vp9', {
      width,
      height,
      bitrate: { small: 2_000_000, balanced: 4_000_000, high: 8_000_000 }[project.exportQuality],
    }),
    info.hasAudio
      ? canEncodeAudio('aac', {
          sampleRate: 48000,
          numberOfChannels: info.audio?.channels ?? 2,
          bitrate: 128000,
        })
      : true,
    info.hasAudio
      ? canEncodeAudio('opus', {
          sampleRate: 48000,
          numberOfChannels: info.audio?.channels ?? 2,
          bitrate: 128000,
        })
      : true,
  ]);
  return { mp4: checks[0] && checks[2], webm: checks[1] && checks[3] };
}
