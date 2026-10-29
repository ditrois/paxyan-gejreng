import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { Minus, Plus, Scissors, Merge, Hand, Undo2, Redo2 } from 'lucide-react';
import { Button } from './ui/button';
import { formatTime, type Cue, type Project } from '../lib/project';
import { clamp, moveCue, overlappingCues, resizeCue, shiftCues } from '../lib/timing';
import { useEditor } from '../lib/store';
import { TimingWaveform } from './TimingWaveform';

type Drag = {
  pointer: number;
  x: number;
  cue: Cue;
  edge: 'move' | 'start' | 'end' | 'chord';
  chord?: string;
  scale: number;
};
interface Props {
  project: Project;
  peaks: number[];
  time: number;
  selected: string | null;
  disabled: boolean;
  onSeek: (t: number) => void;
  onSelect: (id: string) => void;
  onTap: () => void;
  onSplit: () => void;
  onMerge: () => void;
  onNotice: (message: string) => void;
}
export function TimingTimeline({
  project,
  peaks,
  time,
  selected,
  disabled,
  onSeek,
  onSelect,
  onTap,
  onSplit,
  onMerge,
  onNotice,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(600);
  const [offset, setOffset] = useState('0');
  const [scroll, setScroll] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const { edit, beginGesture, endGesture, cancelGesture, undo, redo, past, future, gesture } =
    useEditor();
  const seconds = project.source?.duration ?? 1;
  const contentWidth = Math.max(width, width * zoom);
  const scale = contentWidth / seconds;
  const overlaps = overlappingCues(project.cues);
  const outside = project.cues.flatMap((c) =>
    c.chords.filter((ch) => ch.at < c.start || ch.at >= c.end),
  ).length;
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(
    () => () => {
      if (drag.current) useEditor.getState().cancelGesture();
    },
    [],
  );
  function start(
    event: PointerEvent<HTMLButtonElement>,
    cue: Cue,
    edge: Drag['edge'],
    chord?: string,
  ) {
    if (disabled || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.focus();
    onSelect(cue.id);
    // Focusing this handle may have just committed a numeric field's onBlur edit.
    const current = useEditor.getState().project.cues.find((c) => c.id === cue.id) ?? cue;
    beginGesture();
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      cue: structuredClone(current),
      edge,
      chord,
      scale,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    const delta = Math.round(((event.clientX - state.x) / state.scale) * 1000) / 1000;
    edit((p) => {
      const i = p.cues.findIndex((c) => c.id === state.cue.id);
      if (i < 0) return;
      if (state.edge === 'chord') {
        const original = state.cue.chords.find((ch) => ch.id === state.chord)!;
        const at = clamp(original.at + delta, 0, seconds);
        p.cues[i] =
          Math.abs(at - original.at) < 1e-9
            ? state.cue
            : {
                ...state.cue,
                timing: 'manual',
                confidence: 1,
                chords: state.cue.chords.map((ch) => (ch.id === state.chord ? { ...ch, at } : ch)),
              };
      } else
        p.cues[i] =
          state.edge === 'move'
            ? moveCue(state.cue, delta, seconds)
            : resizeCue(state.cue, state.edge, state.cue[state.edge] + delta, seconds);
    });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    if (!drag.current || drag.current.pointer !== event.pointerId) return;
    drag.current = null;
    if (cancel) cancelGesture();
    else endGesture();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function key(
    event: KeyboardEvent<HTMLButtonElement>,
    cue: Cue,
    edge: Drag['edge'],
    chord?: string,
  ) {
    if (
      drag.current &&
      (event.key === 'Escape' ||
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'))
    ) {
      event.preventDefault();
      event.stopPropagation();
      const pointer = drag.current.pointer;
      drag.current = null;
      cancelGesture();
      if (event.currentTarget.hasPointerCapture(pointer))
        event.currentTarget.releasePointerCapture(pointer);
      return;
    }
    if (disabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 0.1 : 1 / 30);
    edit((p) => {
      const i = p.cues.findIndex((c) => c.id === cue.id);
      if (edge === 'chord') {
        const ch = p.cues[i].chords.find((c) => c.id === chord)!;
        const at = clamp(ch.at + delta, 0, seconds);
        if (Math.abs(at - ch.at) < 1e-9) return;
        ch.at = at;
        p.cues[i].timing = 'manual';
        p.cues[i].confidence = 1;
      } else
        p.cues[i] =
          edge === 'move'
            ? moveCue(p.cues[i], delta, seconds)
            : resizeCue(p.cues[i], edge, p.cues[i][edge] + delta, seconds);
    });
  }
  const events = (cue: Cue, edge: Drag['edge'], chord?: string) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => start(event, cue, edge, chord),
    onPointerMove: move,
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => finish(event),
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => key(event, cue, edge, chord),
  });
  return (
    <section className="timing-workspace" aria-label="Source timing timeline">
      <div className="timing-actions">
        <span className="timing-mode-note">SOURCE TIME · edits apply to every clip</span>
        <div className="timeline-tools">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Undo timing edit"
            onClick={undo}
            disabled={!(past.length || (gesture && gesture.project !== project)) || disabled}
          >
            <Undo2 size={14} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Redo timing edit"
            onClick={redo}
            disabled={!future.length || disabled}
          >
            <Redo2 size={14} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Zoom out timing"
            onClick={() => setZoom((z) => Math.max(1, z / 2))}
            disabled={zoom === 1}
          >
            <Minus size={14} />
          </Button>
          <span>{zoom}×</span>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Zoom in timing"
            onClick={() => setZoom((z) => Math.min(64, z * 2))}
            disabled={zoom === 64}
          >
            <Plus size={14} />
          </Button>
        </div>
      </div>
      <div className="timing-grid">
        <div className="timing-labels">
          <span>WAVEFORM</span>
          <span>{project.subtitleMode === 'text' ? 'SUBTITLES' : 'LYRICS'}</span>
          {project.subtitleMode !== 'text' && <span>CHORDS</span>}
        </div>
        <div
          className="timing-scroll"
          ref={scroller}
          onScroll={(event) => setScroll(event.currentTarget.scrollLeft)}
        >
          <div className="timing-content" style={{ width: contentWidth }}>
            <button
              className="timing-ruler"
              aria-label="Seek source video"
              disabled={disabled}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                onSeek(clamp((e.clientX - rect.left) / scale, 0, seconds));
              }}
            >
              {Array.from({ length: Math.ceil(zoom * 6) + 1 }, (_, i) => (
                <span key={i} style={{ left: `${(i / (zoom * 6)) * 100}%` }}>
                  {seconds / (zoom * 6) < 1
                    ? `${((seconds * i) / (zoom * 6)).toFixed(2)}s`
                    : formatTime((seconds * i) / (zoom * 6))}
                </span>
              ))}
            </button>
            <button
              className="timing-waveform"
              aria-label="Seek on source waveform"
              disabled={disabled}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                onSeek(clamp((e.clientX - rect.left) / scale, 0, seconds));
              }}
            >
              <TimingWaveform
                peaks={peaks}
                width={width}
                scroll={scroll}
                scale={scale}
                seconds={seconds}
              />
            </button>
            <div className="timing-cue-lane">
              {project.cues.map((cue, i) => (
                <div
                  key={cue.id}
                  className={`timing-cue ${selected === cue.id ? 'selected' : ''} ${overlaps.has(cue.id) ? 'overlap' : ''}`}
                  style={{
                    left: cue.start * scale,
                    width: Math.max(2, (cue.end - cue.start) * scale),
                  }}
                >
                  <button
                    className="timing-handle left"
                    aria-label={`Resize line ${i + 1} start`}
                    disabled={disabled}
                    {...events(cue, 'start')}
                  />
                  <button
                    className="timing-cue-body"
                    aria-label={`Move ${cue.textBlock ? 'subtitle' : 'line'} ${i + 1}`}
                    title={`${cue.text || 'Instrumental'} · ${cue.start.toFixed(3)}–${cue.end.toFixed(3)}s. Drag, or use arrows to fine-tune.`}
                    disabled={disabled}
                    {...events(cue, 'move')}
                    onClick={() => {
                      onSelect(cue.id);
                      if (!drag.current) onSeek(cue.start);
                    }}
                  >
                    {cue.text || 'Instrumental'}
                  </button>
                  <button
                    className="timing-handle right"
                    aria-label={`Resize line ${i + 1} end`}
                    disabled={disabled}
                    {...events(cue, 'end')}
                  />
                </div>
              ))}
            </div>
            {project.subtitleMode !== 'text' && (
              <div className="timing-chord-lane">
                {project.cues.flatMap((cue, ci) =>
                  cue.chords.map((ch, i) => (
                    <button
                      key={ch.id}
                      className={`timing-chord ${selected === cue.id ? 'selected' : ''} ${ch.at < cue.start || ch.at >= cue.end ? 'outside' : ''}`}
                      style={{ left: ch.at * scale }}
                      aria-label={`Move line ${ci + 1} chord ${i + 1}`}
                      title={`${ch.symbol} · ${ch.at.toFixed(3)}s. Drag, or use arrows.`}
                      disabled={disabled}
                      {...events(cue, 'chord', ch.id)}
                      onClick={() => {
                        onSelect(cue.id);
                        onSeek(ch.at);
                      }}
                    >
                      {ch.symbol}
                    </button>
                  )),
                )}
              </div>
            )}
            <div className="timing-playhead" style={{ left: time * scale }} aria-hidden="true" />
          </div>
        </div>
      </div>
      <div className="timing-bottom">
        <div className="timing-edit-buttons">
          <Button size="small" disabled={disabled || !project.cues.length} onClick={onTap}>
            <Hand size={13} />
            {project.subtitleMode === 'text' ? 'Tap next subtitle (T)' : 'Tap next line (T)'}
          </Button>
          <Button size="small" disabled={disabled || !selected} onClick={onSplit}>
            <Scissors size={13} />
            {project.subtitleMode === 'text' ? 'Split subtitle' : 'Split line'}
          </Button>
          <Button size="small" disabled={disabled || !selected} onClick={onMerge}>
            <Merge size={13} />
            Merge next
          </Button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const delta = Number(offset);
            if (!Number.isFinite(delta)) return;
            const result = shiftCues(project.cues, delta, seconds);
            edit((p) => {
              p.cues = result.cues;
            });
            onNotice(`Shifted all cues by ${result.applied.toFixed(3)}s within source bounds.`);
          }}
        >
          <label>
            Shift all{' '}
            <input
              type="number"
              aria-label="Global timing offset"
              value={offset}
              step="0.1"
              onChange={(e) => setOffset(e.target.value)}
            />
          </label>
          <Button size="small" type="submit" disabled={disabled || !project.cues.length}>
            Apply offset
          </Button>
        </form>
      </div>
      <p
        className={
          overlaps.size || outside ? 'subtle-warning timing-help' : 'muted small timing-help'
        }
      >
        {overlaps.size
          ? `${overlaps.size} overlapping lines need review. The first matching line is shown in preview.`
          : outside
            ? `${outside} chord events fall outside their lyric interval. Adjust the line boundary or move the chord; it is visible while its line is active.`
            : project.subtitleMode === 'text'
              ? 'Drag a whole subtitle or its edges to time all four rows together. Arrows: one frame; Shift+arrows: 0.1s. Escape cancels a drag.'
              : 'Drag a line to move its chords too. Drag edges or individual chords separately. Arrows: one frame; Shift+arrows: 0.1s. Escape cancels a drag.'}
      </p>
    </section>
  );
}
