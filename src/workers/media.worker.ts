/// <reference lib="webworker" />
import {
  Input,
  ALL_FORMATS,
  BlobSource,
  AudioSampleSink,
  AudioSample,
  CanvasSink,
  Output,
  CanvasSource,
  AudioSampleSource,
  StreamTarget,
  Mp4OutputFormat,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny';
import { dimensions, duration, gainAt, projectSchema } from '../lib/project';
import { drawFrame, drawOverlay } from '../lib/draw';
import { clipFrames, clipSegments, OUTPUT_FPS } from '../lib/clips';
import { loadFonts } from '../lib/fonts';
import type { WorkerRequest, WorkerResult } from '../lib/media';

let canceled = false;
const post = (message: WorkerResult) => self.postMessage(message);
const check = () => {
  if (canceled) throw new Error('Canceled. Your project is unchanged.');
};
const inputFor = (file: File) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
const progress = (message: string, value: number) =>
  post({ kind: 'progress', message, progress: value });

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.kind === 'cancel') {
    canceled = true;
    return;
  }
  canceled = false;
  try {
    if (data.kind === 'inspect') await inspect(data.file);
    else if (navigator.locks)
      await navigator.locks.request('chordcut-export-files', { mode: 'shared' }, () =>
        render(data),
      );
    else await render(data);
  } catch (error) {
    post({
      kind: 'error',
      message: error instanceof Error ? error.message : 'Local processing failed.',
    });
  }
};

async function inspect(file: File) {
  if (file.size > 500 * 1024 ** 2)
    throw new Error('This preview supports videos up to 500 MB. Choose a shorter take.');
  const input = inputFor(file);
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video || !(await video.canDecode()))
      throw new Error(
        'This browser cannot decode this video. Try an H.264 MP4 in desktop Chrome or Edge.',
      );
    const seconds = await input.computeDuration();
    check();
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 600)
      throw new Error('Choose a video between 0 and 10 minutes for this preview.');
    if (video.displayWidth * video.displayHeight > 4096 * 2160)
      throw new Error('Choose a source up to 4K for this preview.');
    if (audio && (!(await audio.canDecode()) || audio.numberOfChannels > 2))
      throw new Error(
        'This preview needs decodable mono/stereo audio. Convert the audio track locally before importing.',
      );
    // Keep 20 ms detail for timing zoom, bounded to 30k values at the input duration limit.
    const peaks = new Array<number>(Math.min(30_000, Math.max(160, Math.ceil(seconds * 50)))).fill(
      0,
    );
    if (audio) {
      const sink = new AudioSampleSink(audio);
      for await (const sample of sink.samples()) {
        try {
          check();
          const pcm = new Float32Array(sample.numberOfFrames);
          sample.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' });
          for (let i = 0; i < pcm.length; i += 32) {
            const bin = Math.floor(
              ((sample.timestamp + i / sample.sampleRate) / seconds) * peaks.length,
            );
            if (bin >= 0 && bin < peaks.length) peaks[bin] = Math.max(peaks[bin], Math.abs(pcm[i]));
          }
        } finally {
          sample.close();
        }
      }
    }
    check();
    post({
      kind: 'info',
      info: {
        duration: seconds,
        width: video.displayWidth,
        height: video.displayHeight,
        hasAudio: !!audio,
        peaks,
      },
    });
  } finally {
    input.dispose();
  }
}

async function render(data: Extract<WorkerRequest, { kind: 'export' }>) {
  await loadFonts();
  const p = projectSchema.parse(data.project);
  const input = inputFor(data.file);
  let output: Output | undefined;
  let writable: FileSystemWritableFileStream | undefined;
  let tempDir: FileSystemDirectoryHandle | undefined;
  let tempName: string | undefined;
  let completed = false;
  try {
    if (!p.clips.length || !p.source || duration(p.clips) > 600)
      throw new Error('Add a valid video clip before exporting (maximum 10 minutes).');
    const vtrack = await input.getPrimaryVideoTrack();
    const atrack = await input.getPrimaryAudioTrack();
    if (!vtrack || !(await vtrack.canDecode()) || (atrack && !(await atrack.canDecode())))
      throw new Error('The source codec is unavailable on this device.');
    const { width, height } = dimensions(p);
    const vcodec = data.format === 'mp4' ? 'avc' : 'vp9';
    const acodec = data.format === 'mp4' ? 'aac' : 'opus';
    if (
      !(await canEncodeVideo(vcodec, { width, height, bitrate: 4_000_000 })) ||
      (atrack &&
        !(await canEncodeAudio(acodec, {
          sampleRate: atrack.sampleRate,
          numberOfChannels: atrack.numberOfChannels,
          bitrate: 128000,
        })))
    ) {
      throw new Error(
        `This device cannot encode ${data.format.toUpperCase()} with the source audio. Try the other format.`,
      );
    }
    const handle =
      data.handle ??
      (await (async () => {
        tempDir = await navigator.storage.getDirectory();
        tempName = `chordcut-export-${crypto.randomUUID()}.${data.format}`;
        return tempDir.getFileHandle(tempName, { create: true });
      })());
    writable = await handle.createWritable();
    output = new Output({
      format:
        data.format === 'mp4' ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
      target: new StreamTarget(writable, { chunked: true, chunkSize: 1024 * 1024 }),
    });
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas rendering is unavailable.');
    const source = new CanvasSource(canvas, {
      codec: vcodec,
      bitrate: 4_000_000,
      keyFrameInterval: 2,
    });
    const audioSource = atrack ? new AudioSampleSource({ codec: acodec, bitrate: 128000 }) : null;
    output.addVideoTrack(source, { frameRate: OUTPUT_FPS });
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    check();
    const sink = new CanvasSink(vtrack, { poolSize: 2 });
    const total = duration(p.clips);
    for (const segment of clipSegments(p.clips)) {
      const { clip, outputStart: clipBase } = segment;
      check();
      const videoTask = async () => {
        // Sample at fixed output timestamps. Source VFR and cuts never accumulate wall-clock drift.
        function* timestamps() {
          for (const frame of clipFrames(segment)) yield frame.sourceTime;
        }
        const frames = clipFrames(segment);
        let count = 0;
        for await (const wrapped of sink.canvasesAtTimestamps(timestamps())) {
          check();
          const frame = frames.next().value!;
          ctx.fillStyle = '#080a08';
          ctx.fillRect(0, 0, width, height);
          if (wrapped)
            drawFrame(
              ctx,
              wrapped.canvas,
              p,
              frame.sourceTime,
              wrapped.canvas.width,
              wrapped.canvas.height,
              width,
              height,
            );
          else drawOverlay(ctx, p, frame.sourceTime, width, height);
          await source.add(frame.outputTime, frame.duration);
          if (++count % 15 === 0)
            progress('Rendering on your device', Math.min(0.98, frame.outputTime / total));
        }
      };
      const audioTask = async () => {
        if (!atrack || !audioSource) return;
        const samples = new AudioSampleSink(atrack);
        for await (const sample of samples.samples(clip.start, clip.end)) {
          try {
            check();
            const sr = sample.sampleRate;
            const first = Math.max(0, Math.ceil((clip.start - sample.timestamp) * sr));
            const last = Math.min(
              sample.numberOfFrames,
              Math.ceil((clip.end - sample.timestamp) * sr),
            );
            if (last <= first) continue;
            const count = last - first;
            const pcm = new Float32Array(count * sample.numberOfChannels);
            const time = clipBase + sample.timestamp + first / sr - clip.start;
            for (let channel = 0; channel < sample.numberOfChannels; channel++) {
              const plane = pcm.subarray(channel * count, (channel + 1) * count);
              sample.copyTo(plane, {
                planeIndex: channel,
                format: 'f32-planar',
                frameOffset: first,
                frameCount: count,
              });
              for (let n = 0; n < count; n++) plane[n] *= Math.max(0, gainAt(p, time + n / sr));
            }
            const edited = new AudioSample({
              format: 'f32-planar',
              data: pcm,
              numberOfChannels: sample.numberOfChannels,
              sampleRate: sr,
              timestamp: time,
            });
            try {
              await audioSource.add(edited);
            } finally {
              edited.close();
            }
          } finally {
            sample.close();
          }
        }
      };
      await Promise.all([videoTask(), audioTask()]);
    }
    check();
    progress('Finishing your video', 0.99);
    await output.finalize();
    post({
      kind: 'complete',
      saved: !!data.handle,
      file: data.handle ? undefined : await handle.getFile(),
    });
    // Retain finalized OPFS files until explicit cache cleanup. Removing one here invalidates its File snapshot.
    completed = true;
  } catch (error) {
    await output?.cancel().catch(() => {});
    await writable?.abort().catch(() => {});
    throw error;
  } finally {
    input.dispose();
    if (!completed && tempDir && tempName) await tempDir.removeEntry(tempName).catch(() => {});
  }
}
