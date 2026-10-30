import { type Project, type Cue } from './project';
import { frameRect } from './framing';
import { CANVAS_FONT, TEXT_FONT } from './fonts';
import { overlayLayout } from './layout';
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const cache = new WeakMap<Project, Map<string, ReturnType<typeof overlayLayout>>>();
export function layoutFor(ctx: Context, p: Project, cue: Cue, w: number, h: number) {
  let entries = cache.get(p);
  if (!entries) {
    entries = new Map();
    cache.set(p, entries);
  }
  const key = cue.id + ':' + w + ':' + h;
  let layout = entries.get(key);
  if (!layout) {
    layout = overlayLayout(p, cue, w, h, (text, size, weight, mono) => {
      ctx.font = `${weight} ${size}px ${mono ? TEXT_FONT : CANVAS_FONT}`;
      return ctx.measureText(text).width;
    });
    entries.set(key, layout);
  }
  return layout;
}
export function drawOverlay(ctx: Context, p: Project, sourceTime: number, w: number, h: number) {
  const scale = h / 720;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  if (p.song.show && (p.song.title || p.song.key || p.song.capo)) {
    ctx.font = `600 ${20 * scale}px ${CANVAS_FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3 * scale;
    let text = [
      p.song.title,
      p.song.key ? `Key: ${p.song.key}` : '',
      p.song.capo ? `Capo: ${p.song.capo}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    while (ctx.measureText(text).width > w * 0.9 && text.length > 1) text = text.slice(0, -2) + '…';
    ctx.strokeText(text, w * 0.05, 35 * scale);
    ctx.fillText(text, w * 0.05, 35 * scale);
  }
  const cue = p.cues.find(
    (c, i) =>
      sourceTime >= c.start &&
      (sourceTime < c.end || (i === p.cues.length - 1 && sourceTime === c.end)),
  );
  if (!cue) {
    ctx.restore();
    return [];
  }
  const layout = layoutFor(ctx, p, cue, w, h),
    fs = layout.fontSize;
  ctx.fillStyle = `rgba(0,0,0,${p.style.background})`;
  ctx.beginPath();
  ctx.roundRect(layout.box.x, layout.box.y, layout.box.width, layout.box.height, 10 * scale);
  ctx.fill();
  const active = cue.chords
    .filter((c) => c.at <= sourceTime)
    .sort((a, b) => a.at - b.at)
    .at(-1)?.id;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = p.style.stroke * scale;
  ctx.lineJoin = 'round';
  for (const row of layout.rows) {
    ctx.font = `600 ${fs}px ${cue.textBlock ? TEXT_FONT : CANVAS_FONT}`;
    ctx.fillStyle = p.style.textColor;
    if (p.style.stroke) ctx.strokeText(row.text, row.x, row.y);
    ctx.fillText(row.text, row.x, row.y);
    for (const ch of row.chords) {
      ctx.font = `700 ${fs * 0.8}px ${CANVAS_FONT}`;
      ctx.fillStyle = p.style.chordColor;
      ctx.globalAlpha = ch.id === active ? 1 : 0.65;
      if (p.style.stroke) ctx.strokeText(ch.symbol, ch.x, ch.y);
      ctx.fillText(ch.symbol, ch.x, ch.y);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  return layout.warnings;
}
export function drawFrame(
  ctx: Context,
  image: CanvasImageSource | OffscreenCanvas,
  p: Project,
  t: number,
  iw: number,
  ih: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = '#080a08';
  ctx.fillRect(0, 0, w, h);
  const rect = frameRect(iw, ih, w, h, p);
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
  drawOverlay(ctx, p, t, w, h);
}
