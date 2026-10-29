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
import {
  dimensions,
  introDuration,
  introFrameTime,
  outputDuration,
  gainAt,
  projectSchema,
} from '../lib/project';
import { drawIntro } from '../lib/intro';
import { drawFrame, drawOverlay } from '../lib/draw';
import { clipFrames, clipSegments, OUTPUT_FPS } from '../lib/clips';
import { loadFonts } from '../lib/fonts';
import { workerRequestSchema } from '../lib/worker-contracts';
import { contextSchema, type JobContext, type Stage } from '../lib/jobs';
import { retainOutput } from '../lib/library';
import type { WorkerRequest } from '../lib/media';

let canceled = false;
let context: JobContext | undefined;
let stage: Stage = 'prepare';
let last = { message: 'Preparing local media', progress: 0 };
const post = (message: object) => self.postMessage({ ...message, context, stage });
const check = () => {
  if (canceled) throw new Error('Canceled. Your project is unchanged.');
};
const inputFor = (file: File) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
const progress = (message: string, value: number) => {
  last = { message, progress: Math.max(0, Math.min(1, value)) };
  post({ kind: 'progress', ...last });
};

self.onmessage = async ({ data: raw }: MessageEvent<WorkerRequest>) => {
  const result = workerRequestSchema.safeParse(raw);
  if (!result.success) {
    const incoming = contextSchema.safeParse(raw?.context);
    if (incoming.success)
      self.postMessage({
        kind: 'error',
        context: incoming.data,
        stage: 'prepare',
        message: 'Invalid local media request.',
      });
    return;
  }
  const data = result.data;
  if (data.kind === 'cancel') {
    if (data.context.jobId === context?.jobId) canceled = true;
    return;
  }
  if (context) return;
  context = data.context;
  stage = 'prepare';
  last = { message: 'Preparing local media', progress: 0 };
  const heartbeat = setInterval(() => post({ kind: 'progress', ...last }), 2000);
  canceled = false;
  try {
    const run = async () => {
      if (data.kind === 'inspect') await inspect(data.file);
      else if (navigator.locks)
        await navigator.locks.request('chordcut-export-files', { mode: 'shared' }, () =>
          render(data),
        );
      else await render(data);
    };
    if (navigator.locks)
      await navigator.locks.request('chordcut-heavy', { ifAvailable: true }, async (lock) => {
        if (!lock)
          throw new Error('Another tab is processing media. Wait for it to finish, then retry.');
        await run();
      });
    else await run();
  } catch (error) {
    if (
      error instanceof DOMException &&
      ['QuotaExceededError', 'NotAllowedError', 'NoModificationAllowedError'].includes(error.name)
    )
      stage = 'storage';
    post({
      kind: 'error',
      message: (error instanceof Error ? error.message : 'Local processing failed.').slice(0, 1000),
    });
  } finally {
    clearInterval(heartbeat);
    context = undefined;
  }
};

async function inspect(file: File) {
  stage = 'decode';
  progress('Checking local video', 0.02);
  if (file.size > 500 * 1024 ** 2)
    throw new Error('This preview supports videos up to 500 MB. Choose a shorter take.');
  const input = inputFor(file);
  let response: object | undefined;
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
            if (bin >= 0 && bin < peaks.length)
              peaks[bin] = Math.min(1, Math.max(peaks[bin], Math.abs(pcm[i])));
          }
        } finally {
          sample.close();
        }
        if (sample.timestamp % 1 < sample.duration)
          progress(
            'Building the local waveform',
            0.1 + 0.7 * Math.min(1, sample.timestamp / seconds),
          );
      }
    }
    check();
    const thumbnails: string[] = [];
    const previews = new CanvasSink(video, { width: 160, height: 90, fit: 'contain', poolSize: 1 });
    for await (const wrapped of previews.canvasesAtTimestamps([0, seconds * 0.5, seconds * 0.9])) {
      check();
      if (!wrapped) continue;
      const blob = await (wrapped.canvas as OffscreenCanvas).convertToBlob({
        type: 'image/jpeg',
        quality: 0.65,
      });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      thumbnails.push(
        'data:image/jpeg;base64,' + btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join('')),
      );
    }
    stage = 'complete';
    const intro = await new CanvasSink(video, {
      width: Math.max(
        1,
        Math.round(
          video.displayWidth * Math.min(1, 1280 / video.displayWidth, 1280 / video.displayHeight),
        ),
      ),
      poolSize: 1,
    }).getCanvas(introFrameTime(seconds));
    if (!intro)
      throw new Error(
        'Could not capture the intro background. Try importing the original video again.',
      );
    const introBlob = await (intro.canvas as OffscreenCanvas).convertToBlob({
      type: 'image/jpeg',
      quality: 0.85,
    });
    const introBytes = new Uint8Array(await introBlob.arrayBuffer());
    const introFrame =
      'data:image/jpeg;base64,' +
      btoa(Array.from(introBytes, (n) => String.fromCharCode(n)).join(''));
    response = {
      kind: 'info',
      info: {
        duration: seconds,
        width: video.displayWidth,
        height: video.displayHeight,
        hasAudio: !!audio,
        audio: audio
          ? {
              sampleRate: audio.sampleRate,
              channels: audio.numberOfChannels,
              codec: (await audio.getCodec()) ?? 'unknown',
            }
          : null,
        rotation: await video.getRotation(),
        thumbnails,
        introFrame,
        peaks,
      },
    };
  } finally {
    input.dispose();
  }
  if (response) post(response);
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
  let response: object | undefined;
  try {
    stage = 'decode';
    progress('Opening source samples', 0.01);
    if (!p.clips.length || !p.source || outputDuration(p) > 600)
      throw new Error('Add a valid video clip before exporting (maximum 10 minutes).');
    if (p.intro.enabled && (!p.song.title.trim() || !p.song.artist.trim()))
      throw new Error('Enter the song title and artist before exporting the intro.');
    const vtrack = await input.getPrimaryVideoTrack();
    const atrack = await input.getPrimaryAudioTrack();
    if (!vtrack || !(await vtrack.canDecode()) || (atrack && !(await atrack.canDecode())))
      throw new Error('The source codec is unavailable on this device.');
    if (
      vtrack.displayWidth * vtrack.displayHeight > 4096 * 2160 ||
      data.file.size > 500 * 1024 ** 2
    )
      throw new Error('Use a source up to 4K and 500 MB for local export.');
    const { width, height } = dimensions(p);
    const vcodec = data.format === 'mp4' ? 'avc' : 'vp9';
    const acodec = data.format === 'mp4' ? 'aac' : 'opus';
    const bitrate = { small: 2_000_000, balanced: 4_000_000, high: 8_000_000 }[p.exportQuality];
    if (
      !(await canEncodeVideo(vcodec, { width, height, bitrate })) ||
      (atrack &&
        !(await canEncodeAudio(acodec, {
          sampleRate: 48000,
          numberOfChannels: atrack.numberOfChannels,
          bitrate: 128000,
        })))
    ) {
      throw new Error(
        `This device cannot encode ${data.format.toUpperCase()} with the source audio. Try the other format.`,
      );
    }
    stage = 'storage';
    const handle =
      data.handle ??
      (await (async () => {
        tempDir = await navigator.storage.getDirectory();
        tempName = `chordcut-export-${data.context.jobId}.${data.format}`;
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
      bitrate,
      keyFrameInterval: 2,
    });
    const audioSource = atrack
      ? new AudioSampleSource({ codec: acodec, bitrate: 128000, transform: { sampleRate: 48000 } })
      : null;
    output.addVideoTrack(source, { frameRate: OUTPUT_FPS });
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    stage = 'encode';
    check();
    const sink = new CanvasSink(vtrack, { poolSize: 2 });
    const offset = introDuration(p);
    const total = outputDuration(p);
    if (offset) {
      const still = await sink.getCanvas(introFrameTime(p.source.duration));
      if (!still)
        throw new Error('The intro frame could not be decoded. Relink the source and retry.');
      drawIntro(ctx, p, still.canvas, still.canvas.width, still.canvas.height, width, height);
      await Promise.all([
        (async () => {
          for (let n = 0; n < offset * OUTPUT_FPS; n++) {
            check();
            await source.add(n / OUTPUT_FPS, 1 / OUTPUT_FPS);
            if (n % 15 === 0)
              progress('Rendering the intro on your device', n / OUTPUT_FPS / total);
          }
        })(),
        (async () => {
          if (!atrack || !audioSource) return;
          for (let second = 0; second < offset; second++) {
            check();
            const silent = new AudioSample({
              format: 'f32-planar',
              data: new Float32Array(atrack.sampleRate * atrack.numberOfChannels),
              numberOfChannels: atrack.numberOfChannels,
              sampleRate: atrack.sampleRate,
              timestamp: second,
            });
            try {
              await audioSource.add(silent);
            } finally {
              silent.close();
            }
          }
        })(),
      ]);
    }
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
          await source.add(offset + frame.outputTime, frame.duration);
          if (++count % 15 === 0)
            progress(
              'Rendering on your device',
              Math.min(0.98, (offset + frame.outputTime) / total),
            );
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
            const time = offset + clipBase + sample.timestamp + first / sr - clip.start;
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
    stage = 'finalize';
    progress('Finishing your video', 0.99);
    await output.finalize();
    let retained = false;
    if (!data.handle && tempName) {
      const file = await handle.getFile();
      retained = await retainOutput({
        file: tempName,
        name: data.name,
        revision: data.context.revision,
        created: Date.now(),
        size: file.size,
        width,
        height,
      })
        .then(() => true)
        .catch(() => false);
    }
    stage = 'complete';
    response = {
      kind: 'complete',
      saved: !!data.handle,
      retained,
      file: data.handle ? undefined : await handle.getFile(),
    };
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
  if (response) post(response);
}
