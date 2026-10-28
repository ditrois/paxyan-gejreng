import { useEffect, useRef } from 'react';

/** Paint just the visible window; zoom never allocates a 64-screen-wide canvas. */
export function TimingWaveform({
  peaks,
  width,
  scroll,
  scale,
  seconds,
}: {
  peaks: number[];
  width: number;
  scroll: number;
  scale: number;
  seconds: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.ceil(width * dpr);
    canvas.height = 40 * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#8fae69';
    for (let x = 0; x < width; x += 2) {
      const first = Math.floor(((scroll + x) / scale / seconds) * peaks.length);
      const last = Math.max(
        first + 1,
        Math.ceil(((scroll + x + 2) / scale / seconds) * peaks.length),
      );
      let peak = 0;
      for (let i = Math.max(0, first); i < Math.min(peaks.length, last); i++)
        peak = Math.max(peak, peaks[i]);
      const h = Math.max(1, peak * 36);
      ctx.fillRect(x, 20 - h / 2, 1, h);
    }
  }, [peaks, width, scroll, scale, seconds]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{ width, height: 40, position: 'sticky', left: 0, display: 'block' }}
    />
  );
}
