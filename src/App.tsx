import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ZodError } from 'zod';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CopyPlus,
  Download,
  FolderOpen,
  Guitar,
  HardDrive,
  LoaderCircle,
  Maximize2,
  Music2,
  Palette,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  ShieldCheck,
  SkipBack,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { Button } from './components/ui/button';
import { useEditor } from './lib/store';
import { HistoryInput, HistoryTextarea } from './components/HistoryInput';
import { TimingTimeline } from './components/TimingTimeline';
import { ClipTimeline } from './components/ClipTimeline';
import { lastClipSample, MIN_CLIP, reorderClips, trimClip } from './lib/clips';
import { previewFrame } from './lib/framing';
import { mergeCues, MIN_CUE, outputTimeForSource, retimeCue, splitCue } from './lib/timing';
import {
  dimensions,
  download,
  duration,
  fingerprint,
  formatTime,
  gainAt,
  id,
  INTRO_SECONDS,
  introDuration,
  introFrameTime,
  outputDuration,
  locate,
  newProject,
  projectSchema,
  readProject,
  splitAt,
  type Project,
  type Cue,
} from './lib/project';
import { example, parseTextSubtitles, type LyricImport } from './lib/lyrics';
import { editCueText, reconcileCues } from './lib/lyric-edit';
import { originalProject } from './lib/plain-project';
import { drawOverlay, layoutFor } from './lib/draw';
import { drawIntro } from './lib/intro';
import { loadFonts } from './lib/fonts';
import { EditorHelp } from './components/EditorHelp';
import { LocalLibrary } from './components/LocalLibrary';
import { BrowserSupport, canProcessVideo } from './components/BrowserSupport';
import { storageBudget } from './lib/library';
import {
  diagnostics,
  cleanPartial,
  interruptedJobs,
  recordJob,
  tabId,
  type JobRecord,
  type JobContext,
  type Stage,
} from './lib/jobs';
import { workerResultSchema, alignResultSchema } from './lib/worker-contracts';
import { exportSupport, mediaWorker, type Format, type MediaInfo } from './lib/media';
import {
  clearTimingCache,
  clearExportCache,
  recover,
  recoveryRaw,
  saveRecovery,
} from './lib/storage';

type Job = JobRecord & {
  message: string;
  progress: number;
  lastProgress: number;
  lastHeard: number;
};
type PickerWindow = Window & {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
};
const explain = (e: unknown) =>
  e instanceof ZodError
    ? e.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(' · ')
    : (e instanceof Error ? e.message : String(e)).slice(0, 1000);

function NumberField({
  label,
  value,
  onCommit,
  min = 0,
  max = 86400,
  step = 0.1,
  disabled = false,
}: {
  label: string;
  value: number;
  onCommit: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        key={value}
        type="number"
        disabled={disabled}
        aria-label={label}
        defaultValue={Number(value.toFixed(3))}
        min={min}
        max={max}
        step={step}
        onBlur={(e) => {
          const n = e.currentTarget.valueAsNumber;
          if (n === Number(value.toFixed(3)) || Math.abs(n - value) < 1e-9) return;
          if (Number.isFinite(n) && n >= min && n <= max) onCommit(n);
          else e.currentTarget.value = String(value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}
function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <section className="control-section">
      <div className="section-heading">
        <h3>{title}</h3>
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </section>
  );
}

export default function App() {
  const { project: p, revision, edit, replace, undo, redo, gesture } = useEditor();
  const [tab, setTab] = useState<'lyrics' | 'style' | 'video'>('lyrics');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [draft, setDraft] = useState(p.lyrics);
  const [time, setTime] = useState(0);
  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [selectedClip, setSelectedClip] = useState<string | null>(null);
  const [timelineMode, setTimelineMode] = useState<'edit' | 'timing'>('edit');
  const modeRef = useRef<'edit' | 'timing'>('edit');
  const [selectedCue, setSelectedCue] = useState<string | null>(null);
  const [tapDone, setTapDone] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [jobIssue, setJobIssue] = useState<{
    kind: Job['kind'];
    stage: Stage;
    message: string;
  } | null>(null);
  const [toast, setToast] = useState('');
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState('Starting local recovery…');
  const [showExport, setShowExport] = useState(false);
  const [savingThumbnail, setSavingThumbnail] = useState(false);
  const [showAlign, setShowAlign] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [saveMode, setSaveMode] = useState<'file' | 'download'>('file');
  const [fontsReady, setFontsReady] = useState(false);
  const fontsLoaded = useRef(false);
  const [gpu, setGpu] = useState(false);
  const [format, setFormat] = useState<Format>('webm');
  const [support, setSupport] = useState<Record<Format, boolean> | null>(null);
  const [lastOutput, setLastOutput] = useState<{ file: File; name: string } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const introImage = useRef<HTMLImageElement | null>(null);
  const introClock = useRef<{ start: number; at: number } | null>(null);
  const sourcePicker = useRef<HTMLInputElement>(null);
  const projectPicker = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const activeJob = useRef<Job | null>(null);
  const cancelRequested = useRef(false);
  const lastJobRecord = useRef(0);
  const cancelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recoveryKnown = useRef<string | null>(null);
  const resolveRecovery = useRef<(() => void) | null>(null);
  const recoveryReady = useRef<Promise<void> | null>(null);
  if (!recoveryReady.current)
    recoveryReady.current = new Promise<void>((resolve) => {
      resolveRecovery.current = resolve;
    });
  const startupRecovery = useRef<Promise<{
    recovered: Project | null;
    interrupted: JobRecord[];
    raw: string | null;
  }> | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const lastSavedRevision = useRef(-1);
  const playingClip = useRef(0);
  const projectRef = useRef(p);
  projectRef.current = p;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const audioGraph = useRef<{
    context: AudioContext;
    gain: GainNode;
    element: HTMLVideoElement;
  } | null>(null);
  const offset = introDuration(p);
  const total = outputDuration(p);
  const clipsKey = JSON.stringify(p.clips);
  const playbackDuration = timelineMode === 'timing' ? (p.source?.duration ?? 0) : total;
  const hit = locate(p.clips, Math.max(0, time - offset));
  const showingIntro = timelineMode === 'edit' && time < offset;
  const sourceTime = timelineMode === 'timing' ? time : showingIntro ? -1 : (hit?.sourceTime ?? 0);
  const size = dimensions(p);
  const pendingText = draft !== p.lyrics || (!!p.lyrics.trim() && !p.cues.length);
  const notice = useCallback((s: string) => setToast(s), []);
  useEffect(() => {
    let active = true;
    void loadFonts()
      .then(() => {
        if (active) {
          fontsLoaded.current = true;
          setFontsReady(true);
        }
      })
      .catch((error) => {
        if (active) notice(explain(error));
      });
    return () => {
      active = false;
    };
  }, [notice]);
  const update = (fn: (next: Project) => void) => {
    try {
      const next = structuredClone(p);
      fn(next);
      projectSchema.parse(next);
      edit(fn);
      return true;
    } catch (error) {
      notice(explain(error));
      return false;
    }
  };

  useEffect(() => {
    setDraft(p.lyrics);
    setSelectedCue(null);
    setTapDone(false);
  }, [p.id, p.lyrics, p.subtitleMode]);
  useEffect(() => {
    if (selectedCue && !p.cues.some((c) => c.id === selectedCue)) {
      setSelectedCue(p.cues[0]?.id ?? null);
      setTapDone(false);
    }
  }, [p.cues, selectedCue]);
  useEffect(() => {
    let active = true;
    startupRecovery.current ??= (async () => ({
      recovered: await recover(),
      interrupted: await interruptedJobs(),
      raw: await recoveryRaw(),
    }))();
    void startupRecovery.current.then(({ recovered, interrupted, raw }) => {
      if (!active) return;
      recoveryKnown.current = raw;
      if (recovered) replace(recovered);
      if (interrupted.length) {
        setToast(
          'Previous local processing did not resume in this tab. Check retained exports or other editor tabs, then relink the source and retry. Discard any partial file in a chosen destination.',
        );
        for (const job of interrupted)
          if (job.status === 'interrupted')
            recordJob({ ...job, reported: true, updated: Date.now() });
      } else if (recovered)
        setToast('Recovered your local session. Select its original video to relink it.');
      setReady(true);
      resolveRecovery.current?.();
    });
    return () => {
      active = false;
    };
  }, [replace]);
  useEffect(() => {
    if (!ready) return;
    if (gesture?.kind === 'pointer') {
      setSaveState('Editing — release to save');
      return;
    }
    if (lastSavedRevision.current === revision) {
      setSaveState('Saved on this device');
      return;
    }
    if (!navigator.storage?.getDirectory || !navigator.locks) {
      setSaveState('Use Save project for a local backup');
      return;
    }
    setSaveState('Saving locally…');
    const snapshot = structuredClone(p);
    const snapshotRevision = revision;
    const timer = setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        try {
          await navigator.locks.request('chordcut-recovery', async () => {
            recoveryKnown.current = await saveRecovery(snapshot, recoveryKnown.current);
          });
          lastSavedRevision.current = snapshotRevision;
          const current = useEditor.getState();
          setSaveState(
            current.gesture?.kind === 'pointer'
              ? 'Editing — release to save'
              : current.revision === snapshotRevision
                ? 'Saved on this device'
                : 'Saving locally…',
          );
        } catch (error) {
          setSaveState('Recovery unavailable — save a JSON backup');
          notice(explain(error));
        }
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [p, ready, notice, gesture, revision]);
  useEffect(() => {
    if (!file) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  useEffect(() => {
    introImage.current = null;
    if (!info?.introFrame) return;
    const image = new Image();
    let active = true;
    image.onload = () => {
      if (active) introImage.current = image;
    };
    image.src = info.introFrame;
    return () => {
      active = false;
      introImage.current = null;
    };
  }, [info?.introFrame]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 8000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      const current = useEditor.getState();
      const hasWork =
        current.project.source ||
        current.project.lyrics ||
        current.project.name !== 'Untitled session' ||
        current.past.length ||
        current.future.length ||
        (current.gesture && current.gesture.project !== current.project);
      if (
        job ||
        current.gesture?.kind === 'pointer' ||
        pendingText ||
        (lastSavedRevision.current !== current.revision && hasWork)
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [job, pendingText]);
  useEffect(
    () => () => {
      workerRef.current?.terminate();
      clearTimeout(cancelTimer.current);
      void audioGraph.current?.context.close();
    },
    [],
  );
  useEffect(() => {
    if (!showExport || !file || !info) return;
    let active = true;
    setSupport(null);
    void exportSupport(p, info)
      .then((result) => {
        if (active) {
          setSupport(result);
          setFormat(result.mp4 ? 'mp4' : 'webm');
        }
      })
      .catch((e) => notice(explain(e)));
    return () => {
      active = false;
    };
  }, [showExport, p, file, info, notice]);

  function pausePlayback() {
    introClock.current = null;
    video.current?.pause();
    setPlaying(false);
  }
  const seek = useCallback((t: number) => {
    const project = projectRef.current;
    const sourceMode = modeRef.current === 'timing';
    const offset = sourceMode ? 0 : introDuration(project);
    const wasIntroPlaying = !!introClock.current;
    const wasPlaying = wasIntroPlaying || (!!video.current && !video.current.paused);
    introClock.current = null;
    const next = Math.max(
      0,
      Math.min(sourceMode ? (project.source?.duration ?? 0) : outputDuration(project), t),
    );
    const location = locate(project.clips, Math.max(0, next - offset));
    setTime(next);
    timeRef.current = next;
    if (video.current && !sourceMode && next < offset) {
      if (wasPlaying) introClock.current = { start: performance.now(), at: next };
      video.current.pause();
      video.current.currentTime = introFrameTime(project.source?.duration ?? 0);
      setPlaying(wasPlaying);
    } else if (video.current && sourceMode) {
      video.current.currentTime = next;
    } else if (video.current && location) {
      playingClip.current = location.index;
      video.current.currentTime = Math.min(location.sourceTime, lastClipSample(location.clip));
      if (wasIntroPlaying) void video.current.play().catch(() => setPlaying(false));
    } else if (video.current) {
      video.current.pause();
      video.current.currentTime = 0;
    }
  }, []);
  function changeTimelineMode(mode: 'edit' | 'timing') {
    const project = projectRef.current;
    const inIntro = modeRef.current === 'edit' && timeRef.current < introDuration(project);
    const currentSource = inIntro ? 0 : (video.current?.currentTime ?? sourceTime);
    pausePlayback();
    modeRef.current = mode;
    setTimelineMode(mode);
    if (mode === 'timing' && !selectedCue) setSelectedCue(project.cues[0]?.id ?? null);
    seek(
      mode === 'timing'
        ? currentSource
        : introDuration(project) + outputTimeForSource(project.clips, currentSource),
    );
  }
  useEffect(() => {
    pausePlayback();
    seek(Math.min(timeRef.current, playbackDuration));
  }, [clipsKey, playbackDuration, seek]);
  useEffect(() => {
    const element = video.current;
    if (!element || !url) return;
    let frame = 0;
    const tick = () => {
      const current = projectRef.current;
      const offset = introDuration(current);
      const clip = current.clips[playingClip.current];
      if (introClock.current) {
        const next = introClock.current.at + (performance.now() - introClock.current.start) / 1000;
        if (modeRef.current !== 'edit' || !offset) {
          introClock.current = null;
          setPlaying(false);
        } else if (next >= offset) {
          introClock.current = null;
          seek(offset);
          void element.play().catch(() => setPlaying(false));
        } else {
          timeRef.current = next;
          setTime(next);
        }
      } else if (!element.paused && modeRef.current === 'timing') {
        timeRef.current = element.currentTime;
        setTime(timeRef.current);
      } else if (!element.paused && clip) {
        const before = offset + duration(current.clips.slice(0, playingClip.current));
        if (element.currentTime >= clip.end - 0.001 || element.ended) {
          const next = current.clips[playingClip.current + 1];
          if (next) {
            playingClip.current++;
            element.currentTime = next.start;
            void element.play().catch(() => {});
          } else {
            element.pause();
            timeRef.current = outputDuration(current);
            setTime(timeRef.current);
            element.currentTime = lastClipSample(clip);
          }
        } else {
          timeRef.current = before + Math.max(0, element.currentTime - clip.start);
          setTime(timeRef.current);
        }
      }
      const ctx = overlay.current?.getContext('2d');
      if (ctx) {
        const d = dimensions(current);
        ctx.clearRect(0, 0, d.width, d.height);
        if (fontsLoaded.current && modeRef.current === 'edit' && timeRef.current < offset) {
          const image = introImage.current;
          drawIntro(
            ctx,
            current,
            image,
            image?.naturalWidth ?? 0,
            image?.naturalHeight ?? 0,
            d.width,
            d.height,
          );
        } else if (fontsLoaded.current && (modeRef.current === 'timing' || current.clips.length))
          drawOverlay(ctx, current, element.currentTime, d.width, d.height);
      }
      const gain =
        modeRef.current === 'timing'
          ? current.audio.muted
            ? 0
            : current.audio.volume
          : Math.max(0, Math.min(1, gainAt(current, timeRef.current)));
      if (audioGraph.current?.element === element)
        audioGraph.current.gain.gain.setTargetAtTime(
          gain,
          audioGraph.current.context.currentTime,
          0.01,
        );
      else element.volume = gain;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [url, seek]);
  const play = useCallback(() => {
    if (!video.current || !file || (modeRef.current === 'edit' && !projectRef.current.clips.length))
      return;
    if (introClock.current) {
      pausePlayback();
      return;
    }
    if (audioGraph.current?.element !== video.current) {
      void audioGraph.current?.context.close();
      const context = new AudioContext();
      const gain = context.createGain();
      context.createMediaElementSource(video.current).connect(gain).connect(context.destination);
      audioGraph.current = { context, gain, element: video.current };
      video.current.volume = 1;
    }
    void audioGraph.current.context.resume();
    if (video.current.paused) {
      const project = projectRef.current;
      const length =
        modeRef.current === 'timing' ? (project.source?.duration ?? 0) : outputDuration(project);
      if (timeRef.current >= length - 0.02) seek(0);
      if (modeRef.current === 'edit' && timeRef.current < introDuration(project)) {
        introClock.current = { start: performance.now(), at: timeRef.current };
        setPlaying(true);
        return;
      }
      void video.current.play().catch((e) => notice(explain(e)));
    } else pausePlayback();
  }, [file, notice, seek]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (useEditor.getState().gesture?.kind === 'pointer') return;
      const target = e.target as HTMLElement;
      if (
        target.closest('input,textarea,select,[role="dialog"],dialog') ||
        (target.closest('button,summary,a') &&
          ['Space', 'ArrowLeft', 'ArrowRight'].includes(e.code) &&
          !target.closest('.timing-cue-body,.timing-chord,.clip-block'))
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (e.code === 'Space') {
        e.preventDefault();
        play();
      } else if (!job && e.key.toLowerCase() === 't' && modeRef.current === 'timing') {
        e.preventDefault();
        tapNextLine();
      } else if (!job && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (modeRef.current === 'timing') splitSelectedCue();
        else splitVideo();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        seek(timeRef.current + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 / 30 : 1));
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [play, seek, redo, undo, job, selectedCue, tapDone, p, sourceTime]);

  function beginJob(kind: Job['kind'], message: string, format?: Format) {
    if (activeJob.current) return null;
    if (useEditor.getState().gesture?.kind === 'pointer') return null;
    useEditor.getState().endGesture();
    const current = useEditor.getState(),
      now = Date.now();
    const value: Job = {
      context: {
        jobId: id(),
        tabId: tabId(),
        projectId: current.project.id,
        revision: current.revision,
      },
      kind,
      format,
      stage: 'prepare',
      status: 'running',
      started: now,
      updated: now,
      message,
      progress: 0,
      lastProgress: now,
      lastHeard: now,
    };
    activeJob.current = value;
    setJobIssue(null);
    cancelRequested.current = false;
    lastJobRecord.current = now;
    setJob(value);
    recordJob(value);
    return value;
  }
  function progressJob(data: {
    context: JobContext;
    stage: Stage;
    message: string;
    progress: number;
  }) {
    const current = activeJob.current;
    if (!current || data.context.jobId !== current.context.jobId) return;
    const now = Date.now(),
      changed = current.progress !== data.progress || current.stage !== data.stage;
    const next = {
      ...current,
      stage: data.stage,
      message: cancelRequested.current ? 'Stopping export…' : data.message,
      progress: data.progress,
      lastHeard: now,
      lastProgress: changed ? now : current.lastProgress,
      updated: now,
    };
    activeJob.current = next;
    setJob(next);
    if (now - lastJobRecord.current > 5000 || current.stage !== next.stage) {
      lastJobRecord.current = now;
      recordJob(next);
    }
  }
  function finishWorker(status: 'complete' | 'failed' | 'canceled' = 'complete', message?: string) {
    clearTimeout(cancelTimer.current);
    workerRef.current?.terminate();
    workerRef.current = null;
    const current = activeJob.current;
    if (current) {
      if (status === 'failed')
        setJobIssue({
          kind: current.kind,
          stage: current.stage,
          message:
            message ??
            'Local processing stopped. Your project is safe; retry or use manual timing.',
        });
      recordJob({
        ...current,
        status,
        stage: status === 'complete' ? 'complete' : current.stage,
        updated: Date.now(),
      });
      if (status !== 'complete') void cleanPartial(current);
    }
    activeJob.current = null;
    setJob(null);
  }
  useEffect(() => {
    const timer = setInterval(() => {
      const current = activeJob.current;
      if (!current) return;
      if (current.stage === 'prepare' && !workerRef.current) return;
      if (Date.now() - current.lastProgress > 300_000 || Date.now() - current.lastHeard > 120_000) {
        finishWorker(
          'failed',
          'Local processing stalled. Your project is safe. Retry at 720p or use manual timing.',
        );
        notice(
          'Local processing stalled. Your project is safe. Retry at 720p or use manual timing.',
        );
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [notice]);
  function cancel() {
    const current = activeJob.current;
    if (!current) return;
    cancelRequested.current = true;
    if (current.kind !== 'export') {
      finishWorker('canceled');
      notice('Canceled. Your edits are unchanged.');
      return;
    }
    workerRef.current?.postMessage({ kind: 'cancel', context: current.context });
    setJob({ ...current, message: 'Stopping export…' });
    cancelTimer.current = setTimeout(() => {
      finishWorker('canceled');
      notice('Export stopped. If you chose a destination, discard any partial file.');
    }, 5000);
  }
  async function importVideo(next: File) {
    await recoveryReady.current;
    if (!canProcessVideo()) {
      notice(
        'Use a secure page in current desktop Chrome/Edge for video processing. JSON backups remain available.',
      );
      return;
    }
    const run = beginJob('import', 'Reading your video locally');
    if (!run) return;
    const previous = useEditor.getState().project;
    let worker: Worker;
    try {
      worker = mediaWorker();
    } catch {
      finishWorker('failed');
      notice('This browser cannot start media workers. Use current desktop Chrome or Edge.');
      return;
    }
    workerRef.current = worker;
    const fail = (message: string) => {
      if (workerRef.current !== worker) return;
      finishWorker(cancelRequested.current ? 'canceled' : 'failed', message);
      notice(message);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail('The media worker stopped. Try a shorter H.264 MP4 in desktop Chrome/Edge.');
    };
    worker.onmessageerror = () =>
      fail('The media worker returned unreadable data. Retry with the original source.');
    worker.onmessage = async ({ data: raw }: MessageEvent<unknown>) => {
      if (workerRef.current !== worker) return;
      const parsed = workerResultSchema.safeParse(raw);
      if (!parsed.success) {
        fail('The media worker returned an invalid response. Retry the import.');
        return;
      }
      const data = parsed.data;
      if (
        data.context.jobId !== run.context.jobId ||
        data.context.revision !== run.context.revision ||
        data.context.projectId !== run.context.projectId
      )
        return;
      if (data.kind === 'progress') {
        progressJob(data);
        return;
      }
      if (data.kind === 'error') {
        fail(data.message);
        return;
      }
      if (data.kind !== 'info') return;
      try {
        const hash = await fingerprint(next);
        if (workerRef.current !== worker) return;
        if (useEditor.getState().revision !== run.context.revision) {
          fail('The project changed while reading media. Import again to keep the latest edits.');
          return;
        }
        const same =
          !!previous.source &&
          previous.source.size === next.size &&
          previous.source.fingerprint === hash;
        if (
          previous.source &&
          !same &&
          !window.confirm(
            'This is a different video. Replace the source and reset clip and cue timing? Your text and style will stay.',
          )
        ) {
          finishWorker('canceled');
          return;
        }
        const source = {
          name: next.name,
          size: next.size,
          lastModified: next.lastModified,
          fingerprint: hash,
          duration: data.info.duration,
          width: data.info.width,
          height: data.info.height,
          rotation: data.info.rotation,
        };
        if (same)
          edit((project) => {
            project.source = source;
          });
        else
          edit((project) => {
            project.source = source;
            project.clips = [{ id: id(), start: 0, end: data.info.duration }];
            const parsed = parseTextSubtitles(project.lyrics, data.info.duration);
            project.cues = parsed.cues;
            project.song = { ...project.song, ...parsed.metadata };
            if (project.name === 'Untitled session')
              project.name = next.name.replace(/\.[^.]+$/, '');
          });
        setFile(next);
        setInfo(data.info);
        setTime(0);
        timeRef.current = 0;
        setPlaying(false);
        setSelectedClip(null);
        finishWorker();
        notice(
          same
            ? 'Source video relinked. Your edits are ready.'
            : 'Video opened. Add your lyrics and chords to get started.',
        );
      } catch (error) {
        fail(explain(error));
      }
    };
    worker.postMessage({ kind: 'inspect', file: next, context: run.context });
  }
  function applyLyrics() {
    if (!p.source) {
      notice('Open your source video first.');
      return;
    }
    try {
      const result = parseTextSubtitles(draft, p.source.duration);
      commitLyrics(result);
    } catch (error) {
      notice(explain(error));
    }
  }
  function commitLyrics(result: LyricImport) {
    if (
      update((next) => {
        next.lyrics = result.sourceText;
        next.subtitleMode = 'text';
        next.cues = reconcileCues(next.cues, result.cues);
        next.song = { ...next.song, ...result.metadata };
      })
    )
      notice(
        result.warnings.join(' ') ||
          `${result.cues.length} text subtitles added with estimated timing. Auto-sync or adjust their timing.`,
      );
  }
  async function openProject(next: File) {
    await recoveryReady.current;
    try {
      const project = await readProject(next);
      if (
        (p.source || pendingText) &&
        !window.confirm(
          'Open this project? Save a JSON backup of the current session first if you need it.',
        )
      )
        return;
      if (activeJob.current) finishWorker('canceled');
      pausePlayback();
      setFile(null);
      setInfo(null);
      setTime(0);
      timeRef.current = 0;
      replace(project);
      setSelectedClip(null);
      notice('Project opened. Select its original video to relink it.');
    } catch (error) {
      notice(`Cannot open project: ${explain(error)}`);
    }
  }
  function saveProject() {
    if (pendingText) {
      notice('Apply your updated lyrics before saving the project.');
      return;
    }
    const safe = projectSchema.parse(p);
    download(
      new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' }),
      `${p.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'session'}.guitarproject.json`,
    );
    notice('Project JSON downloaded. Keep the source video alongside it.');
  }
  function autoSync() {
    if (!file || !p.cues.length) return;
    const run = beginJob('align', 'Preparing local timing');
    if (!run) return;
    const snapshot = structuredClone(useEditor.getState().project);
    pausePlayback();
    setShowAlign(false);
    let worker: Worker;
    try {
      worker = new Worker(new URL('./workers/align.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      finishWorker('failed');
      notice('Local timing workers are unavailable. Use manual timing.');
      return;
    }
    workerRef.current = worker;
    const fail = (message: string) => {
      if (workerRef.current !== worker) return;
      finishWorker(cancelRequested.current ? 'canceled' : 'failed', message);
      notice(message);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail('The local timing worker stopped. Try compatibility mode or manual timing.');
    };
    worker.onmessageerror = () =>
      fail('Local timing returned unreadable data. Use manual timing or retry.');
    worker.onmessage = ({ data: raw }: MessageEvent<unknown>) => {
      if (workerRef.current !== worker) return;
      const parsed = alignResultSchema.safeParse(raw);
      if (!parsed.success) {
        fail('Local timing returned an invalid response. Use manual timing or retry.');
        return;
      }
      const data = parsed.data;
      if (
        data.context.jobId !== run.context.jobId ||
        data.context.revision !== run.context.revision ||
        data.context.projectId !== run.context.projectId
      )
        return;
      if (data.kind === 'progress') {
        progressJob(data);
        return;
      }
      if (data.kind === 'error') {
        fail(`${data.stage}: ${data.message}`);
        return;
      }
      const currentProject = useEditor.getState().project;
      if (
        currentProject.id !== snapshot.id ||
        currentProject.source?.fingerprint !== snapshot.source?.fingerprint ||
        draftRef.current !== snapshot.lyrics ||
        currentProject.lyrics !== snapshot.lyrics ||
        JSON.stringify(currentProject.cues) !== JSON.stringify(snapshot.cues)
      ) {
        fail(
          'Your project changed during analysis. Results were discarded; run sync again when ready.',
        );
        return;
      }
      try {
        projectSchema.parse({ ...snapshot, cues: data.cues });
        edit((next) => {
          next.cues = data.cues;
        });
        finishWorker();
        const aligned = data.cues.filter((c) => c.timing === 'aligned').length;
        notice(
          data.note ??
            `Matched ${aligned}/${data.cues.length} lines. Review timing against the video; singing may need correction.`,
        );
      } catch {
        fail('Timing needs manual review. The existing project is unchanged.');
      }
    };
    worker.postMessage({ file, cues: snapshot.cues, gpu, context: run.context });
  }
  async function startExport() {
    if (!file || !support?.[format]) return;
    if (p.intro.enabled && (!p.song.title.trim() || !p.song.artist.trim())) {
      notice('Enter the song title and artist in Style before exporting the intro.');
      return;
    }
    if (outputDuration(p) > 600) {
      notice('Keep the complete output, including its intro, within 10 minutes.');
      return;
    }
    const run = beginJob('export', 'Choose an export destination', format);
    if (!run) return;
    const snapshot = structuredClone(useEditor.getState().project);
    const filename = `${snapshot.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'tutorial'}.${format}`;
    let handle: FileSystemFileHandle | undefined;
    try {
      const picker = saveMode === 'file' ? (window as PickerWindow).showSaveFilePicker : undefined;
      if (picker)
        handle = await picker({
          suggestedName: filename,
          types: [
            {
              description: `${format.toUpperCase()} video`,
              accept: { [`video/${format}`]: [`.${format}`] },
            },
          ],
        });
      if (activeJob.current?.context.jobId !== run.context.jobId) return;
      if (handle?.name.toLowerCase() === file.name.toLowerCase()) {
        finishWorker('canceled');
        notice('Choose a different filename to protect the original video.');
        return;
      }
      if (!handle) {
        if (!navigator.storage?.getDirectory)
          throw new Error(
            'Browser-download export needs local file storage. Choose a file destination or use supported desktop Chrome/Edge.',
          );
        const budget = await storageBudget(
          outputDuration(snapshot),
          { small: 2_128_000, balanced: 4_128_000, high: 8_128_000 }[snapshot.exportQuality],
        );
        if (budget.available !== null && budget.available < budget.estimatedBytes)
          throw new Error(
            `Browser storage is low. Free at least ${Math.ceil(budget.estimatedBytes / 1024 ** 2)} MB or choose a file destination.`,
          );
      }
      if (activeJob.current?.context.jobId !== run.context.jobId) return;
      setShowExport(false);
      pausePlayback();
      const worker = mediaWorker();
      workerRef.current = worker;
      progressJob({
        context: run.context,
        stage: 'prepare',
        message: 'Preparing local export',
        progress: 0,
      });
      const fail = (message: string) => {
        if (workerRef.current !== worker) return;
        finishWorker(cancelRequested.current ? 'canceled' : 'failed', message);
        notice(message);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        fail(
          'Export stopped unexpectedly. Your project is safe; retry at 720p or choose another format. If you chose a destination, discard any partial file.',
        );
      };
      worker.onmessageerror = () =>
        fail('Export returned unreadable data. Your project is safe; retry locally.');
      worker.onmessage = ({ data: raw }: MessageEvent<unknown>) => {
        if (workerRef.current !== worker) return;
        const parsed = workerResultSchema.safeParse(raw);
        if (!parsed.success) {
          fail('Export returned an invalid response. Your project is safe; retry.');
          return;
        }
        const data = parsed.data;
        if (
          data.context.jobId !== run.context.jobId ||
          data.context.revision !== run.context.revision ||
          data.context.projectId !== run.context.projectId
        )
          return;
        if (data.kind === 'progress') {
          progressJob(data);
          return;
        }
        if (data.kind === 'error') {
          fail(`${data.stage}: ${data.message}`);
          return;
        }
        if (data.kind === 'complete') {
          if (data.file) {
            setLastOutput({ file: data.file, name: filename });
            download(data.file, filename);
          }
          finishWorker();
          notice(
            data.saved
              ? 'Video exported to your chosen file.'
              : data.retained === false
                ? 'Video exported. Download ready; browser retention is unavailable.'
                : 'Video exported. Your download is ready.',
          );
        }
      };
      worker.postMessage({
        kind: 'export',
        file,
        project: snapshot,
        format,
        handle,
        name: filename,
        context: run.context,
      });
    } catch (error) {
      if (activeJob.current?.context.jobId !== run.context.jobId) return;
      if (error instanceof DOMException && error.name === 'AbortError') {
        finishWorker('canceled');
        notice('Export canceled before processing.');
      } else {
        finishWorker('failed', explain(error));
        notice(explain(error));
      }
    }
  }
  async function saveThumbnail() {
    if (
      savingThumbnail ||
      job ||
      !info?.introFrame ||
      !fontsReady ||
      !p.song.title.trim() ||
      !p.song.artist.trim()
    )
      return;
    setSavingThumbnail(true);
    const snapshot = structuredClone(p);
    const frame = info.introFrame;
    try {
      await loadFonts();
      const image = new Image();
      image.src = frame;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Thumbnail rendering is unavailable.');
      drawIntro(ctx, snapshot, image, image.naturalWidth, image.naturalHeight, 1280, 720);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The thumbnail could not be saved. Try again.');
      const name =
        Array.from(snapshot.song.title.replace(/[^\p{L}\p{N} _-]/gu, ''))
          .slice(0, 60)
          .join('') || 'tutorial';
      download(blob, `${name}-thumbnail.png`);
      notice('Thumbnail PNG downloaded (1280 × 720).');
    } catch (error) {
      notice(explain(error));
    } finally {
      setSavingThumbnail(false);
    }
  }
  function tapNextLine() {
    if (!file || !p.source || !p.cues.length || job) return;
    if (tapDone) {
      notice('All lines have been marked. Select a line to time it again.');
      return;
    }
    const index = selectedCue ? p.cues.findIndex((c) => c.id === selectedCue) : 0;
    if (index < 0) return;
    const at = video.current?.currentTime ?? sourceTime;
    if (at >= p.source.duration - MIN_CUE) {
      notice('Seek earlier to leave room for this line.');
      return;
    }
    update((next) => {
      next.cues = retimeCue(next.cues, next.cues[index].id, 'start', at, next.source!.duration);
    });
    setSelectedCue(p.cues[index + 1]?.id ?? null);
    setTapDone(index === p.cues.length - 1);
    const applied = useEditor.getState().project.cues[index].start;
    notice(
      `Marked line ${index + 1} at ${applied.toFixed(3)}s${index + 1 < p.cues.length ? '. Tap T for the next line.' : '. All lines marked.'}`,
    );
  }
  function splitSelectedCue() {
    if (!selectedCue || job) return;
    const index = p.cues.findIndex((c) => c.id === selectedCue);
    if (index < 0) return;
    const parts = splitCue(p.cues[index], video.current?.currentTime ?? sourceTime);
    if (!parts) {
      notice('Place the source playhead inside this line to split near a word boundary.');
      return;
    }
    if (
      update((next) => {
        next.cues.splice(index, 1, ...parts);
      })
    ) {
      setSelectedCue(parts[1].id);
      setTapDone(false);
    }
  }
  function mergeSelectedCue() {
    if (!selectedCue || job) return;
    const index = p.cues.findIndex((c) => c.id === selectedCue);
    if (index < 0 || !p.cues[index + 1]) {
      notice('Select a line with a following line to merge.');
      return;
    }
    update((next) => {
      next.cues.splice(index, 2, mergeCues(next.cues[index], next.cues[index + 1]));
    });
  }
  const setCueTime = (cue: Cue, edge: 'start' | 'end', at: number) =>
    update((next) => {
      const seconds = next.source?.duration;
      if (seconds) next.cues = retimeCue(next.cues, cue.id, edge, at, seconds);
    });
  const selected = Math.max(
    0,
    p.clips.findIndex((c) => c.id === selectedClip),
  );
  const clip = p.clips[selected];
  function pauseClipEdit() {
    pausePlayback();
  }
  function selectClip(clipId: string, seekToStart: boolean) {
    setSelectedClip(clipId);
    setTab('video');
    if (seekToStart) {
      const clips = useEditor.getState().project.clips;
      const index = clips.findIndex((c) => c.id === clipId);
      if (index >= 0) seek(introDuration(projectRef.current) + duration(clips.slice(0, index)));
    }
  }
  function splitVideo() {
    if (job || modeRef.current !== 'edit' || p.clips.length >= 500) return;
    if (timeRef.current < introDuration(p)) {
      notice(
        `The intro is fixed at ${INTRO_SECONDS} seconds. Seek into the video to split a clip.`,
      );
      return;
    }
    pauseClipEdit();
    edit((next) => {
      next.clips = splitAt(next.clips, timeRef.current - introDuration(next));
    });
  }
  function deleteClip() {
    if (!clip || job) return;
    pauseClipEdit();
    setSelectedClip(p.clips[selected + 1]?.id ?? p.clips[selected - 1]?.id ?? null);
    edit((next) => {
      next.clips = next.clips.filter((c) => c.id !== clip.id);
    });
  }
  function repeatClip() {
    if (!clip || job || p.clips.length >= 500) return;
    pauseClipEdit();
    const repeated = { ...clip, id: id() };
    edit((next) => {
      next.clips.splice(selected + 1, 0, repeated);
    });
    setSelectedClip(repeated.id);
  }
  function moveClip(delta: number) {
    if (!clip || job) return;
    pauseClipEdit();
    setSelectedClip(clip.id);
    edit((next) => {
      next.clips = reorderClips(next.clips, clip.id, selected + delta);
    });
  }
  function restoreSource() {
    if (!p.source || job) return;
    const restored = { id: id(), start: 0, end: p.source.duration };
    edit((next) => {
      next.clips = [restored];
    });
    setSelectedClip(restored.id);
  }

  return (
    <div className="app-shell" inert={!ready} aria-busy={!ready}>
      <header className="app-header">
        <a className="brand" href="#" aria-label="Chordcut home">
          <span className="brand-mark">
            <Guitar size={21} />
          </span>
          chordcut<span className="beta">PREVIEW</span>
        </a>
        <div className="project-title">
          <span className="slash">/</span>
          <HistoryInput
            aria-label="Project name"
            disabled={!ready}
            maxLength={160}
            value={p.name}
            onChange={(e) => {
              if (e.target.value.trim())
                edit((next) => {
                  next.name = e.target.value;
                });
            }}
          />
          <ChevronDown size={13} />
        </div>
        <div className="header-actions">
          <span className="save-status">
            <span className="status-dot" />
            {saveState}
          </span>
          <Button
            variant="ghost"
            size="icon"
            title="Help"
            aria-label="Help"
            onClick={() => setShowHelp(true)}
          >
            <CircleHelp size={18} />
          </Button>
          <Button aria-label="Save project" onClick={saveProject} disabled={!!job || pendingText}>
            <Save size={15} />
            <span className="hide-small">Save project</span>
          </Button>
          <Button
            variant="primary"
            disabled={!file || !p.clips.length || !!job || pendingText}
            onClick={() => setShowExport(true)}
          >
            <Download size={15} />
            Export video
          </Button>
        </div>
      </header>

      <div className="workspace-top">
        <div>
          <span className="eyebrow">YOUR NEXT TUTORIAL</span>
          <h1>
            Make every chord count<span>.</span>
          </h1>
        </div>
        <div className="privacy-pill">
          <ShieldCheck size={16} />
          <span>On your device. In your hands.</span>
        </div>
      </div>

      <main className="workspace">
        <aside className="left-panel">
          <div className="source-area">
            <div className="section-heading">
              <h2>Source video</h2>
              <span className="local-label">
                <HardDrive size={12} /> LOCAL
              </span>
            </div>
            <input
              hidden
              type="file"
              ref={sourcePicker}
              accept="video/*,.mp4,.mov,.webm"
              data-testid="video-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importVideo(f);
                e.currentTarget.value = '';
              }}
            />
            <input
              hidden
              type="file"
              ref={projectPicker}
              accept=".json,.guitarproject.json"
              data-testid="project-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void openProject(f);
                e.currentTarget.value = '';
              }}
            />
            <button
              className={`source-card ${file ? 'has-source' : ''}`}
              disabled={!!job || !canProcessVideo()}
              onClick={() => sourcePicker.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!job && e.dataTransfer.files[0]) void importVideo(e.dataTransfer.files[0]);
              }}
            >
              <span className="source-icon">
                {file ? <Video size={23} /> : <Upload size={23} />}
              </span>
              <span>
                <strong>
                  {file?.name ?? (p.source ? 'Relink original video' : 'Drop your video here')}
                </strong>
                <small>
                  {file && info
                    ? `${formatTime(info.duration)} · ${info.width} × ${info.height} · ${(file.size / 1024 ** 2).toFixed(1)} MB`
                    : (p.source?.name ?? 'or click to browse · MP4, MOV, WebM')}
                </small>
              </span>
              {file && <Check size={17} className="accent" />}
            </button>
            <BrowserSupport />
            {info && (
              <div className="source-thumbnails" aria-label="Source video previews">
                {info.thumbnails.map((image, index) => (
                  <img key={index} src={image} alt={`Source preview ${index + 1}`} />
                ))}
              </div>
            )}
            <div className="file-actions">
              <button disabled={!!job} onClick={() => projectPicker.current?.click()}>
                <FolderOpen size={13} />
                Open project
              </button>
              <button
                disabled={!!job}
                onClick={() => {
                  if (
                    window.confirm(
                      'Start a fresh project? Save a JSON backup first if you need the current session.',
                    )
                  ) {
                    pausePlayback();
                    replace(newProject());
                    setFile(null);
                    setInfo(null);
                    setLastOutput(null);
                    seek(0);
                  }
                }}
              >
                <Plus size={13} />
                New session
              </button>
              <button disabled={!!job} onClick={() => setShowLibrary(true)}>
                <HardDrive size={13} />
                On-device library
              </button>
            </div>
          </div>
          <div className="panel-tabs" role="tablist" aria-label="Editor panels">
            {(['lyrics', 'style', 'video'] as const).map((t, i) => (
              <button
                role="tab"
                aria-selected={tab === t}
                tabIndex={tab === t ? 0 : -1}
                onKeyDown={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const tabs = ['lyrics', 'style', 'video'] as const;
                  const index =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? 2
                        : (i + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
                  const next = tabs[index];
                  setTab(next);
                  if (next === 'video' && timelineMode !== 'edit') changeTimelineMode('edit');
                  document.getElementById(`tab-${next}`)?.focus();
                }}
                id={`tab-${t}`}
                aria-controls={`panel-${t}`}
                key={t}
                onClick={() => {
                  setTab(t);
                  if (t === 'video' && timelineMode !== 'edit') changeTimelineMode('edit');
                }}
              >
                {i === 0 ? (
                  <Music2 size={15} />
                ) : i === 1 ? (
                  <Palette size={15} />
                ) : (
                  <Scissors size={15} />
                )}
                {t === 'lyrics' ? 'Lyrics & chords' : t === 'style' ? 'Style' : 'Video'}
              </button>
            ))}
          </div>
          <div
            className="panel-content"
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
          >
            {tab === 'lyrics' && (
              <>
                <Section title="Your song, your words" hint="CHORD SHEET">
                  <label className="sr-only" htmlFor="lyric-input">
                    Lyrics with chords
                  </label>
                  <textarea
                    id="lyric-input"
                    className="lyric-input"
                    placeholder={
                      'C   G             Em   Am\nselamat tinggal masa lalu..\n     F         G        C G\nne suba ngae kenehe metatu..'
                    }
                    wrap="off"
                    maxLength={100000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    spellCheck={false}
                  />
                  <div className="input-hint">
                    <span>Two chord/lyric pairs stay together as one text subtitle.</span>
                    <button onClick={() => setDraft(example)}>Use example</button>
                  </div>
                  {p.originalProject && (
                    <button
                      onClick={() => {
                        try {
                          const previous = originalProject(p);
                          if (previous)
                            download(
                              new Blob([JSON.stringify(previous, null, 2)], {
                                type: 'application/json',
                              }),
                              'original-project.guitarproject.json',
                            );
                        } catch (error) {
                          notice(explain(error));
                        }
                      }}
                    >
                      Download original project backup
                    </button>
                  )}
                  <div className="row-actions">
                    <Button onClick={applyLyrics} disabled={!p.source || !draft.trim() || !!job}>
                      <Plus size={14} />
                      Apply lyrics
                    </Button>
                    <Button
                      variant="primary"
                      disabled={!file || !info?.hasAudio || !p.cues.length || pendingText || !!job}
                      onClick={() => setShowAlign(true)}
                    >
                      <Sparkles size={14} />
                      Auto-sync
                    </Button>
                  </div>
                  {pendingText && (
                    <p className="subtle-warning">
                      {p.originalProject && !p.cues.length
                        ? 'This project needs shorter text blocks before applying. Your original project backup is available above.'
                        : 'Apply your text changes to update the subtitles.'}
                    </p>
                  )}
                </Section>
                <Section title="Timing review" hint={`${p.cues.length} SUBTITLES`}>
                  {p.cues.length ? (
                    <>
                      <p className="muted small">
                        Source-video seconds. Neighbors share boundaries, so timing edits leave no
                        gaps or overlaps.
                      </p>
                      <div className="cue-list">
                        {p.cues.map((cue, index) => (
                          <details
                            className={`cue-card ${sourceTime >= cue.start && sourceTime < cue.end ? 'cue-active' : ''}`}
                            key={cue.id}
                            data-cue-id={cue.id}
                            open={selectedCue === cue.id}
                            onToggle={(event) => {
                              if (event.currentTarget.open) {
                                setSelectedCue(cue.id);
                                setTapDone(false);
                              } else if (selectedCue === cue.id) setSelectedCue(null);
                            }}
                          >
                            <summary>
                              <span className="cue-number">
                                {String(index + 1).padStart(2, '0')}
                              </span>
                              <span className="cue-summary">
                                <span className="text-subtitle-preview">
                                  {cue.text || 'Subtitle'}
                                </span>
                                <small>
                                  {formatTime(cue.start)} — {formatTime(cue.end)}
                                  <b className={`timing-${cue.timing}`}>
                                    {cue.timing === 'estimate'
                                      ? 'Review'
                                      : cue.timing === 'aligned'
                                        ? 'Auto'
                                        : 'Edited'}
                                  </b>
                                </small>
                              </span>
                              <ChevronDown size={13} />
                            </summary>
                            {selectedCue === cue.id && (
                              <div className="cue-controls">
                                <label className="field">
                                  <span>Subtitle text (up to 4 rows)</span>
                                  <HistoryTextarea
                                    className="subtitle-text-input"
                                    aria-label={`Subtitle ${index + 1} text`}
                                    rows={4}
                                    wrap="off"
                                    maxLength={4000}
                                    spellCheck={false}
                                    value={cue.text}
                                    onChange={(e) =>
                                      update((next) => {
                                        const i = next.cues.findIndex((c) => c.id === cue.id);
                                        next.cues[i] = editCueText(next.cues[i], e.target.value);
                                      })
                                    }
                                  />
                                </label>
                                <div className="field-grid">
                                  <NumberField
                                    label={`Subtitle ${index + 1} start`}
                                    value={cue.start}
                                    max={p.source?.duration}
                                    disabled={index === 0}
                                    onCommit={(n) => setCueTime(cue, 'start', n)}
                                  />
                                  <NumberField
                                    label={`Subtitle ${index + 1} end`}
                                    value={cue.end}
                                    max={p.source?.duration}
                                    disabled={index === p.cues.length - 1}
                                    onCommit={(n) => setCueTime(cue, 'end', n)}
                                  />
                                </div>
                                <Button
                                  size="small"
                                  disabled={index === 0}
                                  onClick={() => setCueTime(cue, 'start', sourceTime)}
                                >
                                  Set start at playhead
                                </Button>
                              </div>
                            )}
                          </details>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="empty-cues">
                      <AudioLines size={26} />
                      <p>A place for every line.</p>
                      <span>Your lyric cues will appear here.</span>
                    </div>
                  )}
                </Section>
              </>
            )}
            {tab === 'style' && (
              <>
                <Section title="Song details">
                  {(['title', 'artist', 'key'] as const).map((field) => (
                    <label className="field" key={field}>
                      {field === 'title' ? 'Title' : field === 'artist' ? 'Artist' : 'Key'}
                      <HistoryInput
                        aria-label={
                          field === 'title'
                            ? 'Song title'
                            : field === 'artist'
                              ? 'Song artist'
                              : 'Song key'
                        }
                        maxLength={field === 'key' ? 40 : 160}
                        value={p.song[field]}
                        onChange={(event) =>
                          edit((next) => {
                            next.song[field] = event.target.value;
                          })
                        }
                      />
                    </label>
                  ))}
                  <NumberField
                    label="Capo"
                    value={p.song.capo}
                    max={24}
                    step={1}
                    onCommit={(value) =>
                      update((next) => {
                        next.song.capo = value;
                      })
                    }
                  />
                  <label className="check-field">
                    <HistoryInput
                      type="checkbox"
                      aria-label="Show song details"
                      checked={p.song.show}
                      onChange={(event) =>
                        edit((next) => {
                          next.song.show = event.target.checked;
                        })
                      }
                    />
                    Show title, key and capo
                  </label>
                </Section>
                <Section title="Tutorial intro" hint={`${INTRO_SECONDS} SECONDS`}>
                  <label className="check-field">
                    <HistoryInput
                      type="checkbox"
                      aria-label={`Add ${INTRO_SECONDS}-second intro`}
                      checked={p.intro.enabled}
                      onChange={(event) => {
                        pausePlayback();
                        edit((next) => {
                          next.intro.enabled = event.target.checked;
                        });
                        modeRef.current = 'edit';
                        setTimelineMode('edit');
                        timeRef.current = 0;
                        setTime(0);
                      }}
                    />
                    Add a {INTRO_SECONDS}-second intro
                  </label>
                  <p className="muted small">
                    Song title, artist and “Tutorial Chord Gitar” over a still from your original
                    video. Videos under 40 seconds use the middle frame; longer videos use 00:20.
                    The intro is silent. Save the same design as a 1280 × 720 PNG for your
                    thumbnail.
                  </p>
                  {p.source && p.source.duration < 40 && (
                    <p className="muted small">
                      This video is under 40 seconds. The intro uses its middle frame.
                    </p>
                  )}
                  {p.intro.enabled && (!p.song.title.trim() || !p.song.artist.trim()) && (
                    <p className="subtle-warning">
                      Enter the song title and artist above to complete your intro.
                    </p>
                  )}
                  <div className="row-actions">
                    {p.intro.enabled && (
                      <Button
                        size="small"
                        disabled={!file || !!job}
                        onClick={() => {
                          pausePlayback();
                          modeRef.current = 'edit';
                          setTimelineMode('edit');
                          seek(0);
                        }}
                      >
                        Preview intro
                      </Button>
                    )}
                    <Button
                      size="small"
                      onClick={saveThumbnail}
                      disabled={
                        !file ||
                        !info?.introFrame ||
                        !fontsReady ||
                        !!job ||
                        savingThumbnail ||
                        !p.song.title.trim() ||
                        !p.song.artist.trim()
                      }
                    >
                      <Download size={13} />
                      {savingThumbnail ? 'Saving thumbnail…' : 'Save thumbnail PNG'}
                    </Button>
                  </div>
                </Section>
                <Section title="Make it yours">
                  <div className="preset-grid">
                    {[
                      { name: 'Green room', chordColor: '#d7f78b', background: 0.65 },
                      { name: 'Golden hour', chordColor: '#ffc976', background: 0.8 },
                      { name: 'Clean take', chordColor: '#ffffff', background: 0 },
                    ].map((preset) => (
                      <button
                        className="preset"
                        key={preset.name}
                        onClick={() =>
                          update((n) => {
                            n.style.chordColor = preset.chordColor;
                            n.style.background = preset.background;
                          })
                        }
                      >
                        <span style={{ color: preset.chordColor }}>
                          Am <b>Your lyric</b>
                        </span>
                        <small>{preset.name}</small>
                      </button>
                    ))}
                  </div>
                </Section>
                <Section title="Typography">
                  <label className="range-field">
                    Font size <span>{p.style.fontSize}px</span>
                    <HistoryInput
                      aria-label="Font size"
                      type="range"
                      min={16}
                      max={64}
                      value={p.style.fontSize}
                      onChange={(e) =>
                        edit((n) => {
                          n.style.fontSize = +e.target.value;
                        })
                      }
                    />
                  </label>
                  <div className="field-grid">
                    <label className="field">
                      Lyric color
                      <HistoryInput
                        aria-label="Lyric color"
                        type="color"
                        value={p.style.textColor}
                        onChange={(e) =>
                          edit((n) => {
                            n.style.textColor = e.target.value;
                          })
                        }
                      />
                    </label>
                  </div>
                </Section>
                <Section title="Readability">
                  <label className="range-field">
                    Text outline <span>{p.style.stroke}px</span>
                    <HistoryInput
                      aria-label="Text outline"
                      type="range"
                      min={0}
                      max={4}
                      step={0.5}
                      value={p.style.stroke}
                      onChange={(event) =>
                        edit((next) => {
                          next.style.stroke = +event.target.value;
                        })
                      }
                    />
                  </label>
                  <label className="range-field">
                    Background <span>{Math.round(p.style.background * 100)}%</span>
                    <HistoryInput
                      aria-label="Overlay background"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={p.style.background}
                      onChange={(e) =>
                        edit((n) => {
                          n.style.background = +e.target.value;
                        })
                      }
                    />
                  </label>
                  <label className="range-field">
                    Bottom margin <span>{p.style.bottom}px</span>
                    <HistoryInput
                      aria-label="Bottom margin"
                      type="range"
                      min={12}
                      max={180}
                      value={p.style.bottom}
                      onChange={(e) =>
                        edit((n) => {
                          n.style.bottom = +e.target.value;
                        })
                      }
                    />
                  </label>
                  <p className="muted small">
                    Layout scales with your output size. Preview and export use the same renderer.
                  </p>
                </Section>
              </>
            )}
            {tab === 'video' && (
              <>
                <Section title="Canvas">
                  <div className="aspect-options">
                    {(['16:9', '9:16', '1:1'] as const).map((a) => (
                      <button
                        className={p.aspect === a ? 'selected' : ''}
                        key={a}
                        onClick={() =>
                          edit((n) => {
                            n.aspect = a;
                          })
                        }
                      >
                        <span style={{ aspectRatio: a.replace(':', '/') }} />
                        {a}
                      </button>
                    ))}
                  </div>
                  <label className="field">
                    Framing
                    <select
                      aria-label="Framing"
                      value={p.fit}
                      onChange={(e) =>
                        edit((n) => {
                          n.fit = e.target.value as Project['fit'];
                        })
                      }
                    >
                      <option value="contain">Fit · show the whole frame</option>
                      <option value="cover">Fill · crop to canvas</option>
                    </select>
                  </label>
                  {(['x', 'y', 'zoom'] as const).map((axis) => (
                    <label className="range-field" key={axis}>
                      {axis === 'x'
                        ? 'Horizontal position'
                        : axis === 'y'
                          ? 'Vertical position'
                          : 'Zoom'}
                      <span>
                        {axis === 'zoom'
                          ? `${p.framing.zoom.toFixed(2)}×`
                          : `${Math.round(p.framing[axis] * 100)}%`}
                      </span>
                      <HistoryInput
                        aria-label={
                          axis === 'x'
                            ? 'Horizontal position'
                            : axis === 'y'
                              ? 'Vertical position'
                              : 'Crop zoom'
                        }
                        type="range"
                        min={axis === 'zoom' ? 1 : 0}
                        max={axis === 'zoom' ? 3 : 1}
                        step={0.01}
                        value={p.framing[axis]}
                        onChange={(e) =>
                          edit((next) => {
                            next.framing[axis] = +e.target.value;
                          })
                        }
                      />
                    </label>
                  ))}
                  <Button
                    size="small"
                    onClick={() =>
                      edit((next) => {
                        next.framing = { x: 0.5, y: 0.5, zoom: 1 };
                      })
                    }
                  >
                    Reset framing
                  </Button>
                  <p className="muted small">
                    {size.width} × {size.height} output ·{' '}
                    {p.source
                      ? `${p.source.width} × ${p.source.height} source`
                      : 'Relink a video to preview framing'}
                    . Zoom can reduce source detail.
                  </p>
                </Section>
                <Section
                  title="Selected clip"
                  hint={
                    clip ? `${Math.min(selected + 1, p.clips.length)} / ${p.clips.length}` : 'NONE'
                  }
                >
                  {clip ? (
                    <>
                      <div className="field-grid">
                        <NumberField
                          label="Clip source start"
                          value={clip.start}
                          max={clip.end - Math.min(MIN_CLIP, clip.end - clip.start)}
                          onCommit={(n) =>
                            update((pr) => {
                              pauseClipEdit();
                              pr.clips[selected] = trimClip(
                                pr.clips[selected],
                                'start',
                                n,
                                pr.source!.duration,
                                false,
                              );
                            })
                          }
                        />
                        <NumberField
                          label="Clip source end"
                          value={clip.end}
                          min={clip.start + Math.min(MIN_CLIP, clip.end - clip.start)}
                          max={p.source?.duration}
                          onCommit={(n) =>
                            update((pr) => {
                              pauseClipEdit();
                              pr.clips[selected] = trimClip(
                                pr.clips[selected],
                                'end',
                                n,
                                pr.source!.duration,
                                false,
                              );
                            })
                          }
                        />
                      </div>
                      <div className="row-actions">
                        <Button
                          size="small"
                          onClick={splitVideo}
                          disabled={
                            !file || !!job || timelineMode !== 'edit' || p.clips.length >= 500
                          }
                        >
                          <Scissors size={13} /> Split at playhead
                        </Button>
                        <Button size="small" onClick={deleteClip} disabled={!file || !!job}>
                          <Trash2 size={13} /> Delete clip
                        </Button>
                      </div>
                      <div className="row-actions">
                        <Button
                          size="small"
                          disabled={!file || !!job || selected <= 0}
                          onClick={() => moveClip(-1)}
                        >
                          <ChevronLeft size={13} /> Move earlier
                        </Button>
                        <Button
                          size="small"
                          disabled={!file || !!job || selected >= p.clips.length - 1}
                          onClick={() => moveClip(1)}
                        >
                          Move later <ChevronRight size={13} />
                        </Button>
                      </div>
                      <Button
                        size="small"
                        onClick={repeatClip}
                        disabled={!file || !!job || p.clips.length >= 500}
                      >
                        <CopyPlus size={13} /> Repeat clip
                      </Button>
                    </>
                  ) : (
                    <p className="muted small">Import a video or undo to restore a clip.</p>
                  )}
                </Section>
                <Section title="Original audio">
                  {info && !info.hasAudio && (
                    <p className="muted small">
                      No audio track in this source. Audio controls are unavailable.
                    </p>
                  )}
                  <label className="range-field">
                    <span className="inline-icon">
                      <Volume2 size={14} />
                      Volume
                    </span>
                    <span>{p.audio.muted ? 'Muted' : `${Math.round(p.audio.volume * 100)}%`}</span>
                    <HistoryInput
                      aria-label="Audio volume"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={!info?.hasAudio}
                      value={p.audio.volume}
                      onChange={(e) =>
                        edit((n) => {
                          n.audio.volume = +e.target.value;
                        })
                      }
                    />
                  </label>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={p.audio.muted}
                      disabled={!info?.hasAudio}
                      onChange={(e) =>
                        edit((n) => {
                          n.audio.muted = e.target.checked;
                        })
                      }
                    />
                    Mute source audio
                  </label>
                  <div className="field-grid">
                    <NumberField
                      label="Fade in (seconds)"
                      disabled={!info?.hasAudio}
                      value={p.audio.fadeIn}
                      max={10}
                      onCommit={(n) =>
                        edit((pr) => {
                          pr.audio.fadeIn = n;
                        })
                      }
                    />
                    <NumberField
                      label="Fade out (seconds)"
                      disabled={!info?.hasAudio}
                      value={p.audio.fadeOut}
                      max={10}
                      onCommit={(n) =>
                        edit((pr) => {
                          pr.audio.fadeOut = n;
                        })
                      }
                    />
                  </div>
                </Section>
                <Section title="Local workspace">
                  <p className="muted small">
                    Export downloads are cached on this device. Download a copy before clearing
                    them. Project recovery and original videos are preserved.
                  </p>
                  <Button
                    size="small"
                    disabled={!!job}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Clear cached exports? Make sure your downloads are saved first.',
                        )
                      )
                        void clearExportCache()
                          .then((count) => {
                            setLastOutput(null);
                            notice(
                              `Removed ${count} cached export(s). Your project and source are unchanged.`,
                            );
                          })
                          .catch((e) => notice(explain(e)));
                    }}
                  >
                    <Trash2 size={13} />
                    Clear export cache
                  </Button>
                  <Button
                    size="small"
                    disabled={!!job}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Remove downloaded timing model/runtime assets? Projects and videos stay safe; Auto-sync will need to download them again.',
                        )
                      )
                        void clearTimingCache()
                          .then(() =>
                            notice(
                              'Timing downloads cleared. Manual timing and project files are unchanged.',
                            ),
                          )
                          .catch((e) => notice(explain(e)));
                    }}
                  >
                    Clear timing downloads
                  </Button>
                  <Button
                    size="small"
                    disabled={!!job}
                    onClick={() =>
                      download(
                        new Blob([JSON.stringify(diagnostics(), null, 2)], {
                          type: 'application/json',
                        }),
                        'chordcut-diagnostics.json',
                      )
                    }
                  >
                    Download diagnostics
                  </Button>
                </Section>
              </>
            )}
          </div>
          <div className="panel-footer">
            <ShieldCheck size={14} />
            <span>No account. No uploads. Just your music.</span>
          </div>
        </aside>

        <div className="editor-main">
          <section className="preview-panel" aria-label="Video preview">
            <div className="preview-toolbar">
              <span>
                <span className="live-dot" />
                {timelineMode === 'timing'
                  ? 'SOURCE TIMING PREVIEW'
                  : showingIntro
                    ? `INTRO PREVIEW · ${INTRO_SECONDS} SECONDS`
                    : 'EDITED PREVIEW'}
              </span>
              <div>
                <span>{p.aspect}</span>
                <span>{p.resolution}p</span>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Full screen"
                  aria-label="Full screen preview"
                  onClick={() => {
                    void document
                      .querySelector('.video-stage')
                      ?.requestFullscreen()
                      .catch((e) => notice(explain(e)));
                  }}
                >
                  <Maximize2 size={14} />
                </Button>
              </div>
            </div>
            <div className="preview-well">
              <div
                className={`video-stage ${file ? 'loaded' : ''} ${file && timelineMode === 'edit' && !p.clips.length ? 'no-clips' : ''}`}
                style={{ aspectRatio: p.aspect.replace(':', '/') }}
              >
                {url ? (
                  <>
                    <video
                      ref={video}
                      src={url}
                      playsInline
                      preload="metadata"
                      style={previewFrame(p, size.width, size.height)}
                      onLoadedMetadata={() => seek(timeRef.current)}
                      onPlay={() => setPlaying(true)}
                      onPause={() => {
                        if (!introClock.current) setPlaying(false);
                      }}
                      onEnded={() => {
                        if (modeRef.current === 'timing') {
                          seek(projectRef.current.source?.duration ?? 0);
                          return;
                        }
                        const next = projectRef.current.clips[playingClip.current + 1];
                        if (next && video.current) {
                          playingClip.current++;
                          video.current.currentTime = next.start;
                          void video.current.play();
                        } else seek(outputDuration(projectRef.current));
                      }}
                    />
                    <canvas ref={overlay} width={size.width} height={size.height} />
                    {timelineMode === 'edit' && !p.clips.length && (
                      <div className="no-clips-message">
                        All clips removed. Undo or restore the full source below.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="preview-empty">
                    <div className="fretboard-art">
                      <span />
                      <span />
                      <span />
                      <span />
                      <span />
                      <span />
                      <i />
                      <i />
                      <i />
                      <b className="note-dot note-one" />
                      <b className="note-dot note-two" />
                      <b className="note-dot note-three" />
                    </div>
                    <span className="eyebrow">FROM FIRST TAKE TO FINAL CHORUS</span>
                    <h2>
                      Your song.
                      <br />
                      In sync.
                    </h2>
                    <p>
                      Add your video, bring your lyrics.
                      <br />
                      We’ll help you put it all together.
                    </p>
                    <Button
                      variant="primary"
                      onClick={() => sourcePicker.current?.click()}
                      disabled={!!job}
                    >
                      <Upload size={15} />
                      {p.source ? 'Relink your video' : 'Open a video'}
                    </Button>
                    <small>Everything is edited on your device.</small>
                  </div>
                )}
              </div>
            </div>
            <div className="transport">
              <div className="transport-left">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Return to start"
                  disabled={!file}
                  onClick={() => seek(0)}
                >
                  <SkipBack size={16} />
                </Button>
                <Button
                  className="play-button"
                  variant="ghost"
                  size="icon"
                  aria-label={playing ? 'Pause' : 'Play'}
                  disabled={!file || (timelineMode === 'edit' && !p.clips.length)}
                  onClick={play}
                >
                  {playing ? (
                    <Pause size={18} fill="currentColor" />
                  ) : (
                    <Play size={18} fill="currentColor" />
                  )}
                </Button>
                <span className="timecode">
                  {formatTime(time)}
                  <i>/</i>
                  <span>{formatTime(playbackDuration)}</span>
                </span>
              </div>
              <input
                aria-label="Playhead"
                type="range"
                min={0}
                max={playbackDuration || 1}
                step={0.01}
                value={Math.min(time, playbackDuration)}
                disabled={!file}
                onChange={(e) => seek(+e.target.value)}
              />
              <span className="transport-hint">SPACE TO PLAY</span>
            </div>
          </section>

          <OverlayWarnings
            project={p}
            cue={
              p.cues.find((c) => c.id === selectedCue) ??
              p.cues.find((c) => sourceTime >= c.start && sourceTime < c.end)
            }
            ready={fontsReady}
          />
          {!showExport && jobIssue && (
            <ProcessingIssue issue={jobIssue} onDismiss={() => setJobIssue(null)} />
          )}
          <div className="timeline-switch" role="group" aria-label="Timeline view">
            <Button
              variant={timelineMode === 'edit' ? 'primary' : 'ghost'}
              size="small"
              aria-pressed={timelineMode === 'edit'}
              onClick={() => changeTimelineMode('edit')}
            >
              Edited clips
            </Button>
            <Button
              variant={timelineMode === 'timing' ? 'primary' : 'ghost'}
              size="small"
              aria-pressed={timelineMode === 'timing'}
              onClick={() => changeTimelineMode('timing')}
              disabled={!file}
            >
              Subtitle timing
            </Button>
            <span>
              {timelineMode === 'timing'
                ? 'Time lyrics against the original source, including trimmed sections.'
                : 'Preview the assembled video with cuts, repeats, and audio fades.'}
            </span>
          </div>
          {timelineMode === 'timing' ? (
            <TimingTimeline
              project={p}
              peaks={info?.peaks ?? []}
              time={time}
              selected={selectedCue}
              disabled={!file || !!job}
              onSeek={seek}
              onSelect={(cueId) => {
                pausePlayback();
                setSelectedCue(cueId);
                setTapDone(false);
                setTab('lyrics');
              }}
              onTap={tapNextLine}
              onSplit={splitSelectedCue}
              onMerge={mergeSelectedCue}
              onNotice={notice}
            />
          ) : (
            <ClipTimeline
              project={p}
              peaks={info?.peaks ?? []}
              time={time}
              selected={clip?.id ?? null}
              disabled={!file || !!job}
              busy={!!job}
              onSelect={selectClip}
              onSeek={seek}
              onEditStart={pauseClipEdit}
              onSplit={splitVideo}
              onDelete={deleteClip}
              onDuplicate={repeatClip}
              onRestore={restoreSource}
            />
          )}
        </div>
      </main>

      {lastOutput && (
        <div className="output-bar">
          <Check size={15} />
          <span>Your export is ready.</span>
          <button onClick={() => download(lastOutput.file, lastOutput.name)}>Download again</button>
          <button aria-label="Dismiss export" onClick={() => setLastOutput(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button aria-label="Dismiss notification" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {job && (
        <div className="job-panel" role="status" aria-live="polite">
          <div className="job-heading">
            <LoaderCircle size={17} className="spin" />
            <strong>{job.message}</strong>
            <button onClick={cancel} aria-label="Cancel processing">
              <X size={17} />
            </button>
          </div>
          <progress max={1} value={job.progress} />
          <small>
            {job.kind === 'import'
              ? 'Opening your file. Nothing is uploaded.'
              : 'Working on your device. Keep this tab open.'}
          </small>
          <small>
            Revision {job.context.revision} · {job.stage}
            {job.kind === 'export' ? ' · later edits are not included' : ''}
          </small>
        </div>
      )}
      {showHelp && (
        <Modal title="Using Chordcut" onClose={() => setShowHelp(false)}>
          <EditorHelp />
        </Modal>
      )}
      {showLibrary && (
        <Modal title="On-device library" onClose={() => setShowLibrary(false)}>
          <LocalLibrary
            project={p}
            onOpen={async (file) => {
              await openProject(file);
              setShowLibrary(false);
            }}
            backupDisabled={pendingText || !!job}
            onBackup={saveProject}
          />
        </Modal>
      )}
      {showAlign && (
        <Modal title="Find your rhythm" onClose={() => setShowAlign(false)}>
          <div className="modal-icon">
            <Sparkles size={25} />
          </div>
          <p>
            Generate draft lyric timing with a model running on your device. Your audio stays here.
          </p>
          <p className="muted small">
            First use downloads a multilingual Whisper model and runtime (about 70 MB total).
            Singing, repeats, and instrumental passages may need manual correction. Existing
            manually edited lines are preserved.
          </p>
          <label className="check-field">
            <input type="checkbox" checked={gpu} onChange={(e) => setGpu(e.target.checked)} />
            Use WebGPU (experimental; requires a compatible device)
          </label>
          <p className="muted small">
            Leave unchecked for compatibility mode. Download and analysis stop if this tab closes.
          </p>
          <div className="modal-actions">
            <Button onClick={() => setShowAlign(false)}>Cancel</Button>
            <Button variant="primary" onClick={autoSync}>
              <Sparkles size={15} />
              Start local sync
            </Button>
          </div>
        </Modal>
      )}
      {showExport && (
        <Modal title="Ready for the next play" onClose={() => setShowExport(false)}>
          {jobIssue && <ProcessingIssue issue={jobIssue} onDismiss={() => setJobIssue(null)} />}
          <div className="export-summary">
            <Video size={24} />
            <div>
              <strong>{p.name}</strong>
              <span>
                {formatTime(total)} · {size.width} × {size.height} · 30 fps
              </span>
            </div>
          </div>
          <p className="muted small">
            Lyrics and chords will be burned into the video. Export runs on this device; keep the
            tab open until it finishes.
          </p>
          <div className="field-grid">
            <label className="field">
              Format
              <select
                aria-label="Export format"
                value={format}
                onChange={(e) => setFormat(e.target.value as Format)}
              >
                <option value="mp4" disabled={!support?.mp4}>
                  MP4 · H.264 / AAC{support && !support.mp4 ? ' (unavailable)' : ''}
                </option>
                <option value="webm" disabled={!support?.webm}>
                  WebM · VP9 / Opus{support && !support.webm ? ' (unavailable)' : ''}
                </option>
              </select>
            </label>
            <label className="field">
              Resolution
              <select
                aria-label="Export resolution"
                value={p.resolution}
                onChange={(e) =>
                  edit((n) => {
                    n.resolution = +e.target.value as 720 | 1080;
                  })
                }
              >
                <option value="720">720p</option>
                <option value="1080">1080p</option>
              </select>
            </label>
            <label className="field">
              Quality
              <select
                aria-label="Export quality"
                value={p.exportQuality}
                disabled={!!job}
                onChange={(event) =>
                  edit((next) => {
                    next.exportQuality = event.target.value as Project['exportQuality'];
                  })
                }
              >
                <option value="small">Smaller file · 2 Mbps</option>
                <option value="balanced">Balanced · 4 Mbps</option>
                <option value="high">High · 8 Mbps</option>
              </select>
            </label>
            {(window as PickerWindow).showSaveFilePicker && (
              <label className="field">
                Save using
                <select
                  aria-label="Export destination"
                  value={saveMode}
                  disabled={!!job}
                  onChange={(event) => setSaveMode(event.target.value as 'file' | 'download')}
                >
                  <option value="file">Choose a file destination</option>
                  <option value="download">Browser download and retained copy</option>
                </select>
              </label>
            )}
          </div>
          <p className="muted small">
            Snapshot revision {revision}. Keep this tab open; sleep or reload interrupts processing.
            Edits made after export starts are not included.
          </p>
          {!support && <p className="muted small">Checking local codec support…</p>}
          {support && !support.mp4 && (
            <p className="subtle-warning">
              This device cannot encode MP4 with these settings. WebM is offered when supported;
              audio will never be silently dropped.
            </p>
          )}
          {p.cues.some((c) => c.timing === 'estimate') && (
            <p className="subtle-warning">
              Some lyric cues still use estimated timing. Review playback before your final export.
            </p>
          )}
          {p.intro.enabled && (!p.song.title.trim() || !p.song.artist.trim()) && (
            <p className="subtle-warning">
              Enter the song title and artist in Style before exporting the intro.
            </p>
          )}
          {total > 600 && (
            <p className="subtle-warning">
              Keep the complete output, including its intro, within 10 minutes.
            </p>
          )}
          <div className="modal-actions">
            <Button onClick={() => setShowExport(false)}>Back to editing</Button>
            <Button
              variant="primary"
              disabled={
                !!job ||
                !support?.[format] ||
                total > 600 ||
                (p.intro.enabled && (!p.song.title.trim() || !p.song.artist.trim()))
              }
              onClick={() => void startExport()}
            >
              <Download size={15} />
              Export {format.toUpperCase()}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ProcessingIssue({
  issue,
  onDismiss,
}: {
  issue: { kind: Job['kind']; stage: Stage; message: string };
  onDismiss: () => void;
}) {
  return (
    <div className="processing-issue" role="alert">
      <strong>
        {issue.kind} · {issue.stage}
      </strong>
      <p>{issue.message}</p>
      <Button size="small" onClick={onDismiss}>
        Dismiss error
      </Button>
    </div>
  );
}

function OverlayWarnings({
  project,
  cue,
  ready,
}: {
  project: Project;
  cue: Cue | undefined;
  ready: boolean;
}) {
  const warnings = useMemo(() => {
    if (!ready || !cue) return [];
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return [];
    const { width, height } = dimensions(project);
    return layoutFor(ctx, project, cue, width, height).warnings;
  }, [project, cue, ready]);
  return (
    <>
      {warnings.map((message) => (
        <p className="subtle-warning overlay-warning" role="alert" key={message}>
          {message}
        </p>
      ))}
    </>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
        <Button variant="ghost" size="icon" aria-label="Close dialog" onClick={onClose}>
          <X size={18} />
        </Button>
      </div>
      {children}
    </dialog>
  );
}
