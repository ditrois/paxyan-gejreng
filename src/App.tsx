import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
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
  Redo2,
  Save,
  Scissors,
  ShieldCheck,
  SkipBack,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { Button } from './components/ui/button';
import { useEditor } from './lib/store';
import { HistoryInput } from './components/HistoryInput';
import { TimingTimeline } from './components/TimingTimeline';
import { clamp, mergeCues, MIN_CUE, outputTimeForSource, splitCue } from './lib/timing';
import {
  dimensions,
  download,
  duration,
  fingerprint,
  formatTime,
  gainAt,
  id,
  locate,
  newProject,
  projectSchema,
  readProject,
  splitAt,
  type Project,
  type Cue,
} from './lib/project';
import { example, parseLyrics } from './lib/lyrics';
import { drawOverlay } from './lib/draw';
import {
  exportSupport,
  mediaWorker,
  type Format,
  type MediaInfo,
  type WorkerResult,
} from './lib/media';
import { clearExportCache, recover, recoveryRaw, saveRecovery } from './lib/storage';

type Job = { kind: 'import' | 'align' | 'export'; message: string; progress: number };
type PickerWindow = Window & {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
};
const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));

function NumberField({
  label,
  value,
  onCommit,
  min = 0,
  max = 86400,
  step = 0.1,
}: {
  label: string;
  value: number;
  onCommit: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        key={value}
        type="number"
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
  const { project: p, revision, edit, replace, undo, redo, past, future, gesture } = useEditor();
  const [tab, setTab] = useState<'lyrics' | 'style' | 'video'>('lyrics');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [draft, setDraft] = useState(p.lyrics);
  const [time, setTime] = useState(0);
  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState(0);
  const [timelineMode, setTimelineMode] = useState<'edit' | 'timing'>('edit');
  const modeRef = useRef<'edit' | 'timing'>('edit');
  const [selectedCue, setSelectedCue] = useState<string | null>(null);
  const [tapDone, setTapDone] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [toast, setToast] = useState('');
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState('Starting local recovery…');
  const [showExport, setShowExport] = useState(false);
  const [showAlign, setShowAlign] = useState(false);
  const [gpu, setGpu] = useState(false);
  const [format, setFormat] = useState<Format>('webm');
  const [support, setSupport] = useState<Record<Format, boolean> | null>(null);
  const [lastOutput, setLastOutput] = useState<{ file: File; name: string } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const sourcePicker = useRef<HTMLInputElement>(null);
  const projectPicker = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const cancelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recoveryKnown = useRef<string | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const lastSavedRevision = useRef(-1);
  const playingClip = useRef(0);
  const projectRef = useRef(p);
  projectRef.current = p;
  const audioGraph = useRef<{
    context: AudioContext;
    gain: GainNode;
    element: HTMLVideoElement;
  } | null>(null);
  const total = duration(p.clips);
  const clipsKey = JSON.stringify(p.clips);
  const playbackDuration = timelineMode === 'timing' ? (p.source?.duration ?? 0) : total;
  const hit = locate(p.clips, time);
  const sourceTime = timelineMode === 'timing' ? time : (hit?.sourceTime ?? 0);
  const size = dimensions(p);
  const pendingText = draft !== p.lyrics;
  const canUndo = past.length > 0 || (gesture !== null && gesture.project !== p);
  const notice = useCallback((s: string) => setToast(s), []);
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
  }, [p.id, p.lyrics]);
  useEffect(() => {
    if (selectedCue && !p.cues.some((c) => c.id === selectedCue)) {
      setSelectedCue(p.cues[0]?.id ?? null);
      setTapDone(false);
    }
  }, [p.cues, selectedCue]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const recovered = await recover();
      const raw = await recoveryRaw();
      if (!active) return;
      recoveryKnown.current = raw;
      if (recovered) {
        replace(recovered);
        setToast('Recovered your local session. Select its original video to relink it.');
      }
      setReady(true);
    })();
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
    void exportSupport(p, info.hasAudio)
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

  const seek = useCallback((t: number) => {
    const project = projectRef.current;
    const sourceMode = modeRef.current === 'timing';
    const next = Math.max(
      0,
      Math.min(sourceMode ? (project.source?.duration ?? 0) : duration(project.clips), t),
    );
    const location = locate(project.clips, next);
    setTime(next);
    timeRef.current = next;
    if (video.current && sourceMode) video.current.currentTime = next;
    else if (video.current && location) {
      playingClip.current = location.index;
      video.current.currentTime = location.sourceTime;
    }
  }, []);
  function changeTimelineMode(mode: 'edit' | 'timing') {
    const currentSource = video.current?.currentTime ?? sourceTime;
    modeRef.current = mode;
    setTimelineMode(mode);
    if (mode === 'timing' && !selectedCue) setSelectedCue(projectRef.current.cues[0]?.id ?? null);
    seek(
      mode === 'timing'
        ? currentSource
        : outputTimeForSource(projectRef.current.clips, currentSource),
    );
  }
  useEffect(() => {
    seek(Math.min(timeRef.current, playbackDuration));
  }, [clipsKey, playbackDuration, seek]);
  useEffect(() => {
    const element = video.current;
    if (!element || !url) return;
    let frame = 0;
    const tick = () => {
      const current = projectRef.current;
      const clip = current.clips[playingClip.current];
      if (!element.paused && modeRef.current === 'timing') {
        timeRef.current = element.currentTime;
        setTime(timeRef.current);
      } else if (!element.paused && clip) {
        const before = duration(current.clips.slice(0, playingClip.current));
        if (element.currentTime >= clip.end - 0.015 || element.ended) {
          const next = current.clips[playingClip.current + 1];
          if (next) {
            playingClip.current++;
            element.currentTime = next.start;
            void element.play().catch(() => {});
          } else {
            element.pause();
            timeRef.current = duration(current.clips);
            setTime(timeRef.current);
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
  }, [url]);
  const play = useCallback(() => {
    if (!video.current || !file || (modeRef.current === 'edit' && !projectRef.current.clips.length))
      return;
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
      const length =
        modeRef.current === 'timing'
          ? (projectRef.current.source?.duration ?? 0)
          : duration(projectRef.current.clips);
      if (timeRef.current >= length - 0.02) seek(0);
      void video.current.play().catch((e) => notice(explain(e)));
    } else video.current.pause();
  }, [file, notice, seek]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.closest('input,textarea,select,[role="dialog"],dialog') ||
        (target.closest('button') &&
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
        else
          edit((next) => {
            next.clips = splitAt(next.clips, timeRef.current);
          });
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        seek(timeRef.current + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 / 30 : 1));
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [play, seek, redo, undo, job, selectedCue, tapDone, p, sourceTime]);

  function finishWorker() {
    clearTimeout(cancelTimer.current);
    workerRef.current?.terminate();
    workerRef.current = null;
    setJob(null);
  }
  function cancel() {
    if (job?.kind !== 'export') {
      finishWorker();
      notice('Canceled. Your edits are unchanged.');
      return;
    }
    workerRef.current?.postMessage({ kind: 'cancel' });
    setJob((j) => j && { ...j, message: 'Stopping export…' });
    cancelTimer.current = setTimeout(() => {
      finishWorker();
      notice('Export stopped. If you chose a destination, discard any partial file.');
    }, 5000);
  }
  async function importVideo(next: File) {
    if (job) return;
    const previous = useEditor.getState().project;
    setJob({ kind: 'import', message: 'Reading your video locally', progress: 0 });
    const worker = mediaWorker();
    workerRef.current = worker;
    const fail = (message: string) => {
      finishWorker();
      notice(message);
    };
    worker.onerror = () =>
      fail('The media worker stopped. Try a shorter H.264 MP4 in desktop Chrome/Edge.');
    worker.onmessage = async ({ data }: MessageEvent<WorkerResult>) => {
      if (data.kind === 'error') {
        fail(data.message);
        return;
      }
      if (data.kind !== 'info') return;
      try {
        const hash = await fingerprint(next);
        if (workerRef.current !== worker) return;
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
          finishWorker();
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
        };
        if (same)
          edit((project) => {
            project.source = source;
          });
        else
          edit((project) => {
            project.source = source;
            project.clips = [{ id: id(), start: 0, end: data.info.duration }];
            project.cues = parseLyrics(project.lyrics, data.info.duration).cues;
            if (project.name === 'Untitled session')
              project.name = next.name.replace(/\.[^.]+$/, '');
          });
        setFile(next);
        setInfo(data.info);
        setTime(0);
        timeRef.current = 0;
        setPlaying(false);
        setSelected(0);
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
    worker.postMessage({ kind: 'inspect', file: next });
  }
  function applyLyrics() {
    if (!p.source) {
      notice('Open your source video first.');
      return;
    }
    if (
      p.cues.some((c) => c.timing !== 'estimate') &&
      !window.confirm(
        'Replace the current cues and their timing with this text? You can undo this change.',
      )
    )
      return;
    const result = parseLyrics(draft, p.source.duration);
    if (
      update((next) => {
        next.lyrics = draft;
        next.cues = result.cues;
      })
    )
      notice(
        result.warnings.join(' ') ||
          `${result.cues.length} lyric lines added with estimated spacing. Auto-sync or adjust their timing.`,
      );
  }
  async function openProject(next: File) {
    try {
      const project = await readProject(next);
      if (
        (p.source || pendingText) &&
        !window.confirm(
          'Open this project? Save a JSON backup of the current session first if you need it.',
        )
      )
        return;
      video.current?.pause();
      setFile(null);
      setInfo(null);
      setTime(0);
      timeRef.current = 0;
      replace(project);
      setSelected(0);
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
    if (!file || !p.cues.length || job) return;
    const snapshot = structuredClone(p);
    const rev = revision;
    video.current?.pause();
    setShowAlign(false);
    setJob({ kind: 'align', message: 'Preparing local timing', progress: 0 });
    const worker = new Worker(new URL('./workers/align.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;
    worker.onerror = () => {
      finishWorker();
      notice('The local timing worker stopped. Try compatibility mode or manual timing.');
    };
    worker.onmessage = ({
      data,
    }: MessageEvent<{ kind: string; message: string; progress: number; cues: Cue[] }>) => {
      if (data.kind === 'progress')
        setJob((j) => j && { ...j, message: data.message, progress: data.progress });
      else if (data.kind === 'error') {
        finishWorker();
        notice(`Local timing: ${data.message}`);
      } else if (data.kind === 'complete') {
        finishWorker();
        if (useEditor.getState().revision !== rev) {
          notice(
            'Your project changed during analysis. Results were discarded; run sync again when ready.',
          );
          return;
        }
        const aligned = data.cues.filter((c) => c.timing === 'aligned').length;
        try {
          projectSchema.parse({ ...snapshot, cues: data.cues });
          edit((next) => {
            next.cues = data.cues;
          });
          notice(
            `Matched ${aligned}/${data.cues.length} lines. Review timing against the video; singing may need correction.`,
          );
        } catch (error) {
          notice(`Timing needs manual review: ${explain(error)}`);
        }
      }
    };
    worker.postMessage({ file, cues: snapshot.cues, gpu });
  }
  async function startExport() {
    if (!file || !support?.[format] || job) return;
    const snapshot = structuredClone(p);
    let handle: FileSystemFileHandle | undefined;
    const filename = `${p.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'tutorial'}.${format}`;
    try {
      const picker = (window as PickerWindow).showSaveFilePicker;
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
      if (handle?.name === file.name) {
        notice('Choose a different filename to protect the original video.');
        return;
      }
      setShowExport(false);
      video.current?.pause();
      setJob({ kind: 'export', message: 'Preparing local export', progress: 0 });
      const worker = mediaWorker();
      workerRef.current = worker;
      worker.onerror = () => {
        finishWorker();
        notice(
          'Export stopped unexpectedly. Your project is safe; retry at 720p or choose another format.',
        );
      };
      worker.onmessage = ({ data }: MessageEvent<WorkerResult>) => {
        if (data.kind === 'progress')
          setJob((j) => j && { ...j, message: data.message, progress: data.progress });
        else if (data.kind === 'error') {
          finishWorker();
          notice(data.message);
        } else if (data.kind === 'complete') {
          if (data.file) {
            setLastOutput({ file: data.file, name: filename });
            download(data.file, filename);
          }
          finishWorker();
          notice(
            data.saved
              ? 'Video exported to your chosen file.'
              : 'Video exported. Your download is ready.',
          );
        }
      };
      worker.postMessage({ kind: 'export', file, project: snapshot, format, handle });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) notice(explain(error));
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
      const cue = next.cues[index];
      const delta = at - cue.start;
      cue.start = at;
      cue.end = Math.max(at + MIN_CUE, Math.min(next.source!.duration, cue.end + delta));
      cue.chords = cue.chords.map((ch) => ({
        ...ch,
        at: clamp(ch.at + delta, 0, next.source!.duration),
      }));
      cue.timing = 'manual';
      cue.confidence = 1;
      if (index > 0 && next.cues[index - 1].start < at) {
        next.cues[index - 1].end = at;
        next.cues[index - 1].timing = 'manual';
      }
    });
    setSelectedCue(p.cues[index + 1]?.id ?? null);
    setTapDone(index === p.cues.length - 1);
    notice(
      `Marked line ${index + 1} at ${at.toFixed(3)}s${index + 1 < p.cues.length ? '. Tap T for the next line.' : '. All lines marked.'}`,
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
  const setCue = (cue: Cue, mutate: (c: Cue) => void) =>
    update((next) => {
      const c = next.cues.find((x) => x.id === cue.id)!;
      mutate(c);
      c.timing = 'manual';
      c.confidence = 1;
    });
  const clip = p.clips[Math.min(selected, p.clips.length - 1)];

  return (
    <div className="app-shell">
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
            onClick={() =>
              notice(
                '1. Open a video. 2. Paste [C]lyrics [G]with chords and apply. 3. Auto-sync or edit cue times. 4. Export locally. Space: play. Arrows: seek. Ctrl/Cmd+Z: undo.',
              )
            }
          >
            <CircleHelp size={18} />
          </Button>
          <Button onClick={saveProject} disabled={!!job || pendingText}>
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
              disabled={!!job}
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
                    video.current?.pause();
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
            </div>
          </div>
          <div className="panel-tabs" role="tablist" aria-label="Editor panels">
            {(['lyrics', 'style', 'video'] as const).map((t, i) => (
              <button
                role="tab"
                aria-selected={tab === t}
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
                <Section title="Your song, your words" hint="CHORDPRO">
                  <label className="sr-only" htmlFor="lyric-input">
                    Lyrics with chords
                  </label>
                  <textarea
                    id="lyric-input"
                    className="lyric-input"
                    placeholder={
                      '[C]A little light across the [G]water\n[Am]A melody to bring us [F]home\n\nPaste your lyrics with chords in brackets…'
                    }
                    maxLength={100000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    spellCheck={false}
                  />
                  <div className="input-hint">
                    <span>
                      Put chords in brackets: <code>[Am]</code>
                    </span>
                    <button onClick={() => setDraft(example)}>Use example</button>
                  </div>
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
                    <p className="subtle-warning">Apply your text changes to update the cues.</p>
                  )}
                </Section>
                <Section title="Timing review" hint={`${p.cues.length} LINES`}>
                  {p.cues.length ? (
                    <>
                      <p className="muted small">
                        Source-video seconds. Open a line to adjust lyrics, chords, and timing.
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
                                <span>{cue.text || 'Instrumental chords'}</span>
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
                            <div className="cue-controls">
                              <label className="field">
                                <span>Lyric text</span>
                                <HistoryInput
                                  aria-label={`Line ${index + 1} text`}
                                  value={cue.text}
                                  onChange={(e) =>
                                    setCue(cue, (c) => {
                                      c.text = e.target.value;
                                      c.chords = c.chords.map((ch) => ({
                                        ...ch,
                                        offset: Math.min(ch.offset, Array.from(c.text).length),
                                      }));
                                    })
                                  }
                                />
                              </label>
                              <div className="field-grid">
                                <NumberField
                                  label={`Line ${index + 1} start`}
                                  value={cue.start}
                                  max={cue.end - 0.01}
                                  onCommit={(n) =>
                                    setCue(cue, (c) => {
                                      c.start = n;
                                    })
                                  }
                                />
                                <NumberField
                                  label={`Line ${index + 1} end`}
                                  value={cue.end}
                                  min={cue.start + 0.01}
                                  max={p.source?.duration}
                                  onCommit={(n) =>
                                    setCue(cue, (c) => {
                                      c.end = n;
                                    })
                                  }
                                />
                              </div>
                              <Button
                                size="small"
                                onClick={() =>
                                  setCue(cue, (c) => {
                                    c.start = Math.min(sourceTime, c.end - 0.01);
                                  })
                                }
                              >
                                Set start at playhead
                              </Button>
                              {cue.chords.map((ch, ci) => (
                                <div className="chord-edit" key={ch.id}>
                                  <label className="field">
                                    <span>Chord {ci + 1}</span>
                                    <HistoryInput
                                      aria-label={`Line ${index + 1} chord ${ci + 1}`}
                                      maxLength={40}
                                      value={ch.symbol}
                                      onChange={(e) =>
                                        setCue(cue, (c) => {
                                          c.chords[ci].symbol = e.target.value;
                                        })
                                      }
                                    />
                                  </label>
                                  <NumberField
                                    label={`${ch.symbol || 'Chord'} time`}
                                    value={ch.at}
                                    max={p.source?.duration}
                                    onCommit={(n) =>
                                      setCue(cue, (c) => {
                                        c.chords[ci].at = n;
                                      })
                                    }
                                  />
                                  <NumberField
                                    label={`${ch.symbol || 'Chord'} position`}
                                    value={ch.offset}
                                    max={Array.from(cue.text).length}
                                    step={1}
                                    onCommit={(n) =>
                                      setCue(cue, (c) => {
                                        c.chords[ci].offset = Math.round(n);
                                      })
                                    }
                                  />
                                </div>
                              ))}
                            </div>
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
                    <label className="field">
                      Chord color
                      <HistoryInput
                        aria-label="Chord color"
                        type="color"
                        value={p.style.chordColor}
                        onChange={(e) =>
                          edit((n) => {
                            n.style.chordColor = e.target.value;
                          })
                        }
                      />
                    </label>
                  </div>
                </Section>
                <Section title="Readability">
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
                      <option value="cover">Fill · center crop</option>
                    </select>
                  </label>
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
                          max={clip.end - 0.05}
                          onCommit={(n) =>
                            update((pr) => {
                              pr.clips[Math.min(selected, pr.clips.length - 1)].start = n;
                            })
                          }
                        />
                        <NumberField
                          label="Clip source end"
                          value={clip.end}
                          min={clip.start + 0.05}
                          max={p.source?.duration}
                          onCommit={(n) =>
                            update((pr) => {
                              pr.clips[Math.min(selected, pr.clips.length - 1)].end = n;
                            })
                          }
                        />
                      </div>
                      <div className="row-actions">
                        <Button
                          size="small"
                          onClick={() =>
                            edit((n) => {
                              n.clips = splitAt(n.clips, time);
                            })
                          }
                        >
                          <Scissors size={13} />
                          Split at playhead
                        </Button>
                        <Button
                          size="small"
                          onClick={() =>
                            edit((n) => {
                              n.clips.splice(selected, 1);
                              setSelected(0);
                            })
                          }
                        >
                          <Trash2 size={13} />
                          Delete clip
                        </Button>
                      </div>
                      <div className="row-actions">
                        <Button
                          size="small"
                          disabled={selected <= 0}
                          onClick={() =>
                            edit((n) => {
                              [n.clips[selected - 1], n.clips[selected]] = [
                                n.clips[selected],
                                n.clips[selected - 1],
                              ];
                              setSelected(selected - 1);
                            })
                          }
                        >
                          <ChevronLeft size={13} />
                          Move earlier
                        </Button>
                        <Button
                          size="small"
                          disabled={selected >= p.clips.length - 1}
                          onClick={() =>
                            edit((n) => {
                              [n.clips[selected + 1], n.clips[selected]] = [
                                n.clips[selected],
                                n.clips[selected + 1],
                              ];
                              setSelected(selected + 1);
                            })
                          }
                        >
                          Move later
                          <ChevronRight size={13} />
                        </Button>
                      </div>
                    </>
                  ) : (
                    <p className="muted small">Import a video or undo to restore a clip.</p>
                  )}
                </Section>
                <Section title="Original audio">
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
                {timelineMode === 'timing' ? 'SOURCE TIMING PREVIEW' : 'EDITED PREVIEW'}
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
                className={`video-stage ${file ? 'loaded' : ''}`}
                style={{ aspectRatio: p.aspect.replace(':', '/') }}
              >
                {url ? (
                  <>
                    <video
                      ref={video}
                      src={url}
                      playsInline
                      preload="metadata"
                      style={{ objectFit: p.fit }}
                      onLoadedMetadata={() => seek(timeRef.current)}
                      onPlay={() => setPlaying(true)}
                      onPause={() => setPlaying(false)}
                      onEnded={() => {
                        if (modeRef.current === 'timing') {
                          setTime(projectRef.current.source?.duration ?? 0);
                          return;
                        }
                        const next = projectRef.current.clips[playingClip.current + 1];
                        if (next && video.current) {
                          playingClip.current++;
                          video.current.currentTime = next.start;
                          void video.current.play();
                        }
                      }}
                    />
                    <canvas ref={overlay} width={size.width} height={size.height} />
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
              Lyrics & chord timing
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
                video.current?.pause();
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
            <section className="timeline-panel" aria-label="Video timeline">
              <div className="timeline-toolbar">
                <div className="inline-icon">
                  <AudioLines size={16} />
                  <h2>Timeline</h2>
                  <span className="count-pill">
                    {p.clips.length} clip{p.clips.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="timeline-tools">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Undo"
                    title="Undo (Ctrl/Cmd+Z)"
                    disabled={!canUndo || !!job}
                    onClick={undo}
                  >
                    <Undo2 size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Redo"
                    disabled={!future.length || !!job}
                    onClick={redo}
                  >
                    <Redo2 size={15} />
                  </Button>
                  <span className="tool-divider" />
                  <Button
                    variant="ghost"
                    size="small"
                    disabled={!file || !!job}
                    onClick={() => {
                      edit((n) => {
                        n.clips = splitAt(n.clips, time);
                      });
                      setTab('video');
                    }}
                  >
                    <Scissors size={14} />
                    Split
                  </Button>
                </div>
              </div>
              <div className="timeline-body">
                <div className="track-labels">
                  <span>VIDEO</span>
                  <span>
                    <Music2 size={11} /> LYRICS
                  </span>
                </div>
                <div className="tracks">
                  <div className="ruler">
                    {Array.from({ length: 7 }, (_, i) => (
                      <span key={i}>{formatTime((total * i) / 6)}</span>
                    ))}
                  </div>
                  <div className="video-track">
                    {p.clips.length ? (
                      p.clips.map((c, i) => (
                        <button
                          key={c.id}
                          className={`clip-block ${selected === i ? 'clip-selected' : ''}`}
                          style={{ width: `${((c.end - c.start) / total) * 100}%` }}
                          onClick={() => {
                            setSelected(i);
                            setTab('video');
                            seek(duration(p.clips.slice(0, i)));
                          }}
                          aria-label={`Select clip ${i + 1}`}
                        >
                          <span>
                            <Video size={12} />
                            {p.source?.name ?? 'Source video'}
                          </span>
                          <svg viewBox="0 0 160 30" preserveAspectRatio="none" aria-hidden="true">
                            {Array.from({ length: info?.peaks.length ? 160 : 0 }, (_, k) => {
                              const src = c.start + (k / 160) * (c.end - c.start);
                              const peak =
                                info?.peaks[
                                  Math.min(
                                    info!.peaks.length - 1,
                                    Math.floor(
                                      (src / (p.source?.duration || 1)) * info!.peaks.length,
                                    ),
                                  )
                                ] ?? 0;
                              return (
                                <rect
                                  key={k}
                                  x={k}
                                  y={15 - Math.max(1, peak * 14)}
                                  width={0.65}
                                  height={Math.max(2, peak * 28)}
                                />
                              );
                            })}
                          </svg>
                        </button>
                      ))
                    ) : (
                      <div className="empty-track">Your video will land here</div>
                    )}
                  </div>
                  <div className="lyric-track">
                    {p.clips.flatMap((c, ci) => {
                      const base = duration(p.clips.slice(0, ci));
                      return p.cues
                        .filter((cue) => cue.end > c.start && cue.start < c.end)
                        .map((cue) => {
                          const start = base + Math.max(c.start, cue.start) - c.start;
                          const end = base + Math.min(c.end, cue.end) - c.start;
                          return (
                            <button
                              key={`${c.id}-${cue.id}`}
                              className="lyric-block"
                              style={{
                                left: `${(start / total) * 100}%`,
                                width: `${((end - start) / total) * 100}%`,
                              }}
                              onClick={() => {
                                seek(start);
                                setTab('lyrics');
                              }}
                              title={cue.text}
                            >
                              {cue.text || 'Instrumental'}
                            </button>
                          );
                        });
                    })}
                    {!p.cues.length && (
                      <span className="empty-track">Lyrics & chords, perfectly placed</span>
                    )}
                  </div>
                  {total > 0 && (
                    <div className="playhead-line" style={{ left: `${(time / total) * 100}%` }}>
                      <span />
                    </div>
                  )}
                </div>
              </div>
              <div className="timeline-footer">
                <span>
                  <ShieldCheck size={12} />
                  Private by design
                </span>
                <span>Source-time cues · non-destructive edits</span>
              </div>
            </section>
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
        </div>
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
            First use downloads a multilingual Whisper model (roughly 100 MB). Singing, repeats, and
            instrumental passages may need manual correction. Existing manually edited lines are
            preserved.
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
          </div>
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
          <div className="modal-actions">
            <Button onClick={() => setShowExport(false)}>Back to editing</Button>
            <Button
              variant="primary"
              disabled={!support?.[format]}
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
    dialog.showModal();
    return () => dialog.close();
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
