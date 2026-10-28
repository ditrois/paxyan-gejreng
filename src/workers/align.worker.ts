/// <reference lib="webworker" />
import { Input, ALL_FORMATS, BlobSource, AudioSampleSink } from 'mediabunny';
import { alignWords, type Word } from '../lib/lyrics';
import { localRuntime } from '../lib/runtime';

import { alignRequestSchema, type AlignRequest } from '../lib/worker-contracts';
import { contextSchema, type JobContext, type Stage } from '../lib/jobs';
let context: JobContext | undefined,
  stage: Stage = 'prepare';
let runtimeModuleUrl: string | undefined;
let last = { message: 'Preparing local timing', progress: 0 };
const send = (message: object) => self.postMessage({ ...message, context, stage });
const status = (message: string, progress: number) => {
  last = { message, progress };
  send({ kind: 'progress', ...last });
};
self.onmessage = async ({ data: raw }) => {
  const parsed = alignRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const incoming = contextSchema.safeParse(raw?.context);
    if (incoming.success)
      self.postMessage({
        kind: 'error',
        context: incoming.data,
        stage: 'prepare',
        message: 'Invalid local timing request.',
      });
    return;
  }
  if (context) return;
  context = parsed.data.context;
  stage = 'prepare';
  const heartbeat = setInterval(() => send({ kind: 'progress', ...last }), 2000);
  try {
    if (navigator.locks)
      await navigator.locks.request('chordcut-heavy', { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Error('Another tab is processing media. Wait, then retry.');
        const result = await analyze(parsed.data);
        if (result) send(result);
      });
    else {
      const result = await analyze(parsed.data);
      if (result) send(result);
    }
  } catch (error) {
    send({
      kind: 'error',
      message: (error instanceof Error
        ? error.message
        : 'Local timing failed. Use manual timing.'
      ).slice(0, 1000),
    });
  } finally {
    clearInterval(heartbeat);
    if (runtimeModuleUrl) URL.revokeObjectURL(runtimeModuleUrl);
    runtimeModuleUrl = undefined;
    context = undefined;
  }
};
async function analyze(data: AlignRequest) {
  const input = new Input({ source: new BlobSource(data.file), formats: ALL_FORMATS });
  let response: object | undefined;
  try {
    stage = 'decode';
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode()))
      throw new Error('No decodable audio. Use manual timing for this video.');
    const seconds = await input.computeDuration();
    if (seconds > 600) throw new Error('Use a take up to 10 minutes for local timing.');
    status('Reading audio locally', 0.02);
    // Only mono 16 kHz inference audio is retained (38.4 MB at 10 minutes), never decoded video/full-rate multichannel PCM.
    const audio = new Float32Array(Math.ceil(seconds * 16000));
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        const frames = sample.numberOfFrames;
        const planes = Array.from({ length: sample.numberOfChannels }, (_, c) => {
          const plane = new Float32Array(frames);
          sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          return plane;
        });
        const start = Math.max(0, Math.ceil(sample.timestamp * 16000));
        const end = Math.min(audio.length, Math.ceil((sample.timestamp + sample.duration) * 16000));
        for (let i = start; i < end; i++) {
          const index = Math.max(
            0,
            Math.min(frames - 1, Math.floor((i / 16000 - sample.timestamp) * sample.sampleRate)),
          );
          audio[i] = planes.reduce((s, plane) => s + plane[index], 0) / planes.length;
        }
      } finally {
        sample.close();
      }
    }
    let audible = false;
    for (let n = 0; n < audio.length; n += 16)
      if (Math.abs(audio[n]) > 0.0001) {
        audible = true;
        break;
      }
    if (!audible) {
      response = {
        kind: 'complete',
        cues: data.cues.map((c) =>
          c.timing === 'manual' ? c : { ...c, timing: 'estimate', confidence: 0 },
        ),
        note: 'No audible audio was detected. Use manual timing.',
      };
      return response;
    }
    stage = 'model';
    status('Downloading local timing model (first use)', 0.08);
    const {
      AutomaticSpeechRecognitionPipeline,
      WhisperForConditionalGeneration,
      AutoTokenizer,
      AutoProcessor,
      env,
    } = await import('@huggingface/transformers');
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    // Some component discovery helpers omit revision; keep every model request pinned anyway.
    env.remotePathTemplate = '{model}/resolve/5332fcc35e32a33b86612b9a57a89be7906102b1/';
    // Single-thread WASM works on static hosts without cross-origin isolation.
    env.backends.onnx.wasm!.numThreads = 1;
    const runtime = await localRuntime();
    runtimeModuleUrl = runtime.moduleUrl;
    env.backends.onnx.wasm!.wasmBinary = runtime.binary;
    env.backends.onnx.wasm!.wasmPaths = { mjs: runtime.moduleUrl };
    const modelId = 'Xenova/whisper-tiny';
    const options = {
      revision: '5332fcc35e32a33b86612b9a57a89be7906102b1',
      device: data.gpu ? ('webgpu' as const) : ('wasm' as const),
      dtype: 'q8' as const,
      progress_callback: (event: { status: string; file?: string; progress?: number }) => {
        if ('progress' in event && typeof event.progress === 'number')
          status(
            `Loading ${'file' in event ? event.file : 'model'}`,
            0.08 + (event.progress / 100) * 0.35,
          );
      },
    };
    // Construct explicitly: pipeline() in Transformers.js 4.3 probes unpinned /main metadata,
    // even when revision is provided, which breaks warm-cache offline startup.
    const [tokenizer, processor, model] = await Promise.all([
      AutoTokenizer.from_pretrained(modelId, options),
      AutoProcessor.from_pretrained(modelId, options),
      WhisperForConditionalGeneration.from_pretrained(modelId, options),
    ]);
    const transcriber = new AutomaticSpeechRecognitionPipeline({
      task: 'automatic-speech-recognition',
      model,
      tokenizer,
      processor,
    });
    try {
      stage = 'inference';
      status('Listening locally. Keep this tab open.', 0.45);
      const result = await transcriber(audio, {
        return_timestamps: 'word',
        chunk_length_s: 25,
        stride_length_s: 4,
      });
      const item = Array.isArray(result) ? result[0] : result;
      const words: Word[] = (item.chunks ?? []).flatMap(
        (ch: { text: string; timestamp: [number | null, number | null] }) =>
          ch.timestamp[0] != null && ch.timestamp[1] != null
            ? [{ text: ch.text, start: ch.timestamp[0], end: ch.timestamp[1] }]
            : [],
      );
      status('Matching your supplied lyrics', 0.95);
      const cues = alignWords(data.cues, words).map((c) => ({
        ...c,
        start: Math.max(0, Math.min(seconds - 0.01, c.start)),
        end: Math.max(0.01, Math.min(seconds, c.end)),
      }));
      response = { kind: 'complete', cues };
    } finally {
      await transcriber.dispose();
    }
  } catch (error) {
    response = {
      kind: 'error',
      message: (error instanceof Error
        ? error.message
        : 'Local timing failed. Manual timing is available.'
      ).slice(0, 1000),
    };
  } finally {
    input.dispose();
  }
  return response;
}
