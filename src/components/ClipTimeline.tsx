import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  AudioLines,
  CopyPlus,
  GripVertical,
  Minus,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Button } from './ui/button';
import { useEditor } from '../lib/store';
import {
  cuesForSegments,
  MIN_CLIP,
  OUTPUT_FPS,
  reorderClips,
  trimClip,
  type Segment,
} from '../lib/clips';
import {
  editedSegments,
  introDuration,
  INTRO_SECONDS,
  outputDuration,
  type Clip,
  type Project,
} from '../lib/project';

interface Props {
  project: Project;
  peaks: number[];
  time: number;
  selected: string | null;
  disabled: boolean;
  busy: boolean;
  onSelect: (id: string, seek: boolean) => void;
  onSeek: (at: number) => void;
  onEditStart: () => void;
  onSplit: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onRestore: () => void;
}
type Drag = {
  pointer: number;
  element: HTMLButtonElement;
  x: number;
  lastX: number;
  scroll: number;
  scale: number;
  clip: Clip;
  segments: Segment[];
  edge: 'move' | 'start' | 'end';
  moved: boolean;
  destination: number;
};
type DragView = {
  id: string;
  scale: number;
  seconds: number;
  delta: number;
  gap: number;
  edge: Drag['edge'];
};

function Waveform({
  segments,
  peaks,
  sourceDuration,
  width,
  scroll,
  scale,
}: {
  segments: Segment[];
  peaks: number[];
  sourceDuration: number;
  width: number;
  scroll: number;
  scale: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    node.width = Math.ceil(width * dpr);
    node.height = 62 * dpr;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#a4ca79';
    let index = 0;
    for (let x = 0; x < width; x += 2) {
      const time = (scroll + x) / scale;
      while (index < segments.length && segments[index].outputEnd <= time) index++;
      const segment = segments[index];
      if (!segment) break;
      if (time < segment.outputStart) continue;
      const at = segment.clip.start + time - segment.outputStart;
      const first = Math.floor((at / sourceDuration) * peaks.length);
      const last = Math.max(
        first + 1,
        Math.ceil((Math.min(segment.clip.end, at + 2 / scale) / sourceDuration) * peaks.length),
      );
      let peak = 0;
      for (let n = Math.max(0, first); n < Math.min(last, peaks.length); n++)
        peak = Math.max(peak, peaks[n]);
      const height = Math.max(1, peak * 26);
      ctx.fillRect(x, 44 - height / 2, 1, height);
    }
  }, [segments, peaks, sourceDuration, width, scroll, scale]);
  return (
    <canvas
      ref={canvas}
      className="clip-waveform"
      aria-hidden="true"
      style={{ width, height: 62 }}
    />
  );
}

export function ClipTimeline({
  project,
  peaks,
  time,
  selected,
  disabled,
  busy,
  onSelect,
  onSeek,
  onEditStart,
  onSplit,
  onDelete,
  onDuplicate,
  onRestore,
}: Props) {
  const { edit, beginGesture, endGesture, undo, redo, past, future, gesture } = useEditor();
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(600);
  const [scroll, setScroll] = useState(0);
  const [view, setView] = useState<DragView | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const animation = useRef(0);
  const suppressClick = useRef(false);
  const total = outputDuration(project);
  const offset = introDuration(project);
  const scale = view?.scale ?? Math.max(width / (total || 1), 24) * zoom;
  const contentWidth = Math.max(width, Math.max(total, view?.seconds ?? 0) * scale);
  const segments = useMemo(() => editedSegments(project), [project.clips, offset]);
  const instances = useMemo(
    () =>
      cuesForSegments(
        segments.filter(
          (s) => s.outputEnd * scale >= scroll && s.outputStart * scale <= scroll + width,
        ),
        project.cues,
      ),
    [segments, project.cues, scale, scroll, width],
  );
  const selectedClip = project.clips.find((c) => c.id === selected);

  useEffect(() => {
    const node = scroller.current!;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  function cancel() {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    cancelAnimationFrame(animation.current);
    useEditor.getState().cancelGesture();
    setView(null);
    suppressClick.current = state.moved;
    if (state.element.hasPointerCapture(state.pointer))
      state.element.releasePointerCapture(state.pointer);
    setAnnouncement('Clip edit canceled.');
  }
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (
        drag.current &&
        (event.key === 'Escape' ||
          ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'))
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      }
    };
    const focus = (event: FocusEvent) => {
      if (drag.current && event.target !== drag.current.element) cancel();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('focusin', focus);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('focusin', focus);
      cancelAnimationFrame(animation.current);
      if (drag.current) useEditor.getState().cancelGesture();
    };
  }, []);

  function applyDrag(x: number) {
    const state = drag.current;
    const node = scroller.current;
    if (!state || !node) return;
    state.lastX = x;
    const pixels = x - state.x + node.scrollLeft - state.scroll;
    if (!state.moved && Math.abs(pixels) < 4) return;
    state.moved = true;
    const delta = pixels / state.scale;
    const original = state.segments.find((s) => s.clip.id === state.clip.id)!;
    let gap = original.outputStart;
    if (state.edge === 'move') {
      const center = original.outputStart + original.length / 2 + delta;
      state.destination = state.segments.filter(
        (s) => s.clip.id !== state.clip.id && s.outputStart + s.length / 2 < center,
      ).length;
      const target = state.segments[state.destination];
      gap = state.destination <= original.index ? target.outputStart : target.outputEnd;
    } else {
      edit((p) => {
        const index = p.clips.findIndex((c) => c.id === state.clip.id);
        if (index >= 0)
          p.clips[index] = trimClip(
            state.clip,
            state.edge as 'start' | 'end',
            state.clip[state.edge as 'start' | 'end'] + delta,
            p.source!.duration,
          );
      });
    }
    setView((v) => v && { ...v, delta: pixels, gap });
  }
  function start(event: PointerEvent<HTMLButtonElement>, clip: Clip, edge: Drag['edge']) {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    // A numeric input may commit on blur before this snapshot is taken.
    const current = useEditor.getState().project;
    const fresh = current.clips.find((c) => c.id === clip.id)!;
    onEditStart();
    onSelect(clip.id, false);
    beginGesture();
    suppressClick.current = false;
    drag.current = {
      pointer: event.pointerId,
      element: event.currentTarget,
      x: event.clientX,
      lastX: event.clientX,
      scroll: scroller.current!.scrollLeft,
      scale,
      clip: fresh,
      segments: editedSegments(current),
      edge,
      moved: false,
      destination: current.clips.findIndex((c) => c.id === clip.id),
    };
    setView({ id: clip.id, scale, seconds: outputDuration(current), delta: 0, gap: 0, edge });
    event.currentTarget.setPointerCapture(event.pointerId);
    const pan = () => {
      const node = scroller.current;
      const state = drag.current;
      if (!state || !node) return;
      const rect = node.getBoundingClientRect();
      const amount = state.lastX < rect.left + 28 ? -12 : state.lastX > rect.right - 28 ? 12 : 0;
      if (state.moved && amount) {
        const before = node.scrollLeft;
        node.scrollLeft += amount;
        if (node.scrollLeft !== before) applyDrag(state.lastX);
      }
      animation.current = requestAnimationFrame(pan);
    };
    animation.current = requestAnimationFrame(pan);
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(animation.current);
    if (state.moved && state.edge === 'move')
      edit((p) => {
        p.clips = reorderClips(p.clips, state.clip.id, state.destination);
      });
    endGesture();
    suppressClick.current = state.moved;
    setView(null);
    if (state.element.hasPointerCapture(state.pointer))
      state.element.releasePointerCapture(state.pointer);
    if (state.moved)
      setAnnouncement(
        state.edge === 'move'
          ? `Clip moved to position ${state.destination + 1}.`
          : 'Clip trim applied.',
      );
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, clip: Clip, edge: Drag['edge']) {
    if (disabled || drag.current) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      onEditStart();
      onDelete();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.ctrlKey || event.metaKey) return;
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    if (edge === 'move' && !event.altKey) return; // Ordinary arrows seek; Alt+arrows reorder.
    if (edge !== 'move' && event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onEditStart();
    edit((p) => {
      const index = p.clips.findIndex((c) => c.id === clip.id);
      if (edge === 'move') p.clips = reorderClips(p.clips, clip.id, index + direction);
      else
        p.clips[index] = trimClip(
          p.clips[index],
          edge,
          p.clips[index][edge] + direction * (event.shiftKey ? 0.1 : 1 / OUTPUT_FPS),
          p.source!.duration,
        );
    });
  }
  const events = (clip: Clip, edge: Drag['edge']) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => start(event, clip, edge),
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.pointer === event.pointerId) applyDrag(event.clientX);
    },
    onPointerUp: finish,
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onFocus: () => onSelect(clip.id, false),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => key(event, clip, edge),
  });
  return (
    <section className="timeline-panel clip-timeline" aria-label="Video timeline">
      <div className="timeline-toolbar">
        <div className="inline-icon">
          <AudioLines size={16} />
          <h2>Timeline</h2>
          <span className="count-pill">
            {project.clips.length} clip{project.clips.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="timeline-tools">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo"
            disabled={busy || !(past.length || (gesture && gesture.project !== project))}
            onClick={undo}
          >
            <Undo2 size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo"
            disabled={busy || !future.length}
            onClick={redo}
          >
            <Redo2 size={15} />
          </Button>
          <Button
            variant="ghost"
            size="small"
            disabled={disabled || !total || project.clips.length >= 500}
            onClick={onSplit}
          >
            <Scissors size={14} />
            Split
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Repeat selected clip"
            title="Repeat selected clip"
            disabled={disabled || !selectedClip || project.clips.length >= 500}
            onClick={onDuplicate}
          >
            <CopyPlus size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Ripple delete selected clip"
            title="Ripple delete selected clip"
            disabled={disabled || !selectedClip}
            onClick={onDelete}
          >
            <Trash2 size={15} />
          </Button>
        </div>
      </div>
      <div className="clip-toolbar">
        <span id="clip-instructions">Drag to reorder · drag edges to trim</span>
        <div className="timeline-tools">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom out clips"
            disabled={zoom === 1 || !!view}
            onClick={() => setZoom((z) => Math.max(1, z / 2))}
          >
            <Minus size={14} />
          </Button>
          <span>{zoom}×</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom in clips"
            disabled={zoom === 64 || !!view}
            onClick={() => setZoom((z) => Math.min(64, z * 2))}
          >
            <Plus size={14} />
          </Button>
        </div>
      </div>
      <div className="clip-grid">
        <div className="clip-labels">
          <span>VIDEO</span>
          <span>SUBTITLES</span>
        </div>
        <div
          className="clip-scroll"
          ref={scroller}
          onScroll={(event) => setScroll(event.currentTarget.scrollLeft)}
        >
          <div className="clip-content" style={{ width: contentWidth }}>
            <button
              className="clip-ruler"
              aria-label="Seek edited video"
              disabled={disabled || !total}
              onClick={(event) =>
                onSeek(
                  Math.max(
                    0,
                    Math.min(
                      total,
                      (event.clientX - event.currentTarget.getBoundingClientRect().left) / scale,
                    ),
                  ),
                )
              }
            >
              {Array.from({ length: Math.ceil(width / 100) + 2 }, (_, n) => {
                const i = Math.floor(scroll / 100) + n;
                return (
                  <span key={i} style={{ left: i * 100 }}>
                    {((i * 100) / scale).toFixed(scale > 100 ? 2 : 1)}s
                  </span>
                );
              })}
            </button>
            <div className="clip-video-track">
              {offset > 0 && (
                <button
                  className="clip-intro"
                  aria-label={`Preview ${INTRO_SECONDS}-second intro`}
                  style={{ left: 0, width: offset * scale }}
                  disabled={disabled}
                  onClick={() => {
                    onEditStart();
                    onSeek(0);
                  }}
                >
                  <strong>Intro · {INTRO_SECONDS}s</strong>
                  <small>Song title · artist · Tutorial Chord Guitar</small>
                </button>
              )}
              <Waveform
                segments={segments}
                peaks={peaks}
                sourceDuration={project.source?.duration || 1}
                width={width}
                scroll={scroll}
                scale={scale}
              />
              {segments.map(({ clip, index, outputStart, length }) => (
                <div
                  key={clip.id}
                  className={`clip-block ${selected === clip.id ? 'clip-selected' : ''} ${view?.id === clip.id && view.edge === 'move' && view.delta ? 'clip-dragging' : ''}`}
                  data-clip-id={clip.id}
                  style={{
                    left: outputStart * scale,
                    width: length * scale,
                    transform:
                      view?.id === clip.id && view.edge === 'move'
                        ? `translateX(${view.delta}px)`
                        : undefined,
                  }}
                >
                  <button
                    className="clip-move"
                    aria-label={`Select clip ${index + 1}`}
                    aria-pressed={selected === clip.id}
                    aria-describedby="clip-instructions"
                    disabled={disabled}
                    {...events(clip, 'move')}
                    onClick={(event) => {
                      if (suppressClick.current && event.detail !== 0) {
                        suppressClick.current = false;
                        return;
                      }
                      onSelect(clip.id, true);
                    }}
                    title={`Source ${clip.start.toFixed(3)}–${clip.end.toFixed(3)}s. Alt+arrows: reorder. Delete: ripple delete.`}
                  >
                    <span>
                      <GripVertical size={12} />
                      {index + 1} · {project.source?.name ?? 'Video'}
                    </span>
                    <small>
                      {clip.start.toFixed(2)}–{clip.end.toFixed(2)}s
                    </small>
                  </button>
                  {(['start', 'end'] as const).map((edge) => (
                    <button
                      key={edge}
                      className={`clip-trim clip-trim-${edge}`}
                      aria-label={`Trim clip ${index + 1} ${edge}`}
                      title={`Trim ${edge}. Arrows: one frame; Shift+arrows: 0.1s.`}
                      disabled={disabled}
                      {...events(clip, edge)}
                    >
                      <span />
                    </button>
                  ))}
                </div>
              ))}
              {!total && (
                <div className="clip-empty">
                  {project.source ? (
                    <Button size="small" onClick={onRestore} disabled={disabled}>
                      Restore full source
                    </Button>
                  ) : (
                    'Open a video to start editing'
                  )}
                </div>
              )}
              {view?.edge === 'move' && view.delta !== 0 && (
                <div className="clip-drop-marker" style={{ left: view.gap * scale }}>
                  <span>DROP</span>
                </div>
              )}
            </div>
            <div className="lyric-track">
              {instances.map((instance) => (
                <button
                  key={instance.key}
                  className="lyric-block"
                  style={{
                    left: instance.start * scale,
                    width: (instance.end - instance.start) * scale,
                  }}
                  disabled={disabled}
                  onClick={() => onSeek(instance.start)}
                  title={instance.cue.text || 'Instrumental'}
                >
                  {instance.cue.text || 'Instrumental'}
                  {instance.chords.map((ch) => (
                    <i
                      key={ch.id}
                      className="clip-chord-tick"
                      title={ch.symbol}
                      style={{
                        left: `${((ch.at - instance.start) / (instance.end - instance.start)) * 100}%`,
                      }}
                    />
                  ))}
                </button>
              ))}
              {!instances.length && (
                <span className="empty-track">Lyrics follow every cut and repeat</span>
              )}
            </div>
            {total > 0 && (
              <div className="playhead-line" style={{ left: Math.min(total, time) * scale }}>
                <span />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="clip-footer">
        <span>
          {selectedClip
            ? `Selected source: ${selectedClip.start.toFixed(3)}–${selectedClip.end.toFixed(3)}s`
            : 'Source video stays unchanged'}
        </span>
        <span>
          {total.toFixed(3)}s · {OUTPUT_FPS} fps trim steps · min. {MIN_CLIP.toFixed(3)}s
        </span>
      </div>
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </section>
  );
}
