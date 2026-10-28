import { type Project, type Cue } from './project';
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function drawOverlay(ctx: Context, p: Project, sourceTime: number, w: number, h: number) {
  const cue = p.cues.find((c) => sourceTime >= c.start && sourceTime < c.end);
  if (!cue) return;
  const scale = h / 720;
  const fs = p.style.fontSize * scale;
  const pad = w * 0.05;
  ctx.save();
  ctx.font = `600 ${fs}px Arial, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const chars = Array.from(cue.text);
  const lines: { text: string; start: number }[] = [];
  let text = '',
    start = 0;
  for (let i = 0; i < chars.length; i++) {
    if (ctx.measureText(text + chars[i]).width > w - pad * 2 && text) {
      const split = text.lastIndexOf(' ');
      if (split > text.length / 2) {
        lines.push({ text: text.slice(0, split), start });
        start += Array.from(text.slice(0, split + 1)).length;
        text = text.slice(split + 1);
      } else {
        lines.push({ text, start });
        start = i;
        text = '';
      }
    }
    text += chars[i];
  }
  if (text || !lines.length) lines.push({ text, start });
  const row = fs * 2.45;
  const boxHeight = row * lines.length + fs * 0.9;
  const bottom = h - p.style.bottom * scale;
  ctx.fillStyle = `rgba(0,0,0,${p.style.background})`;
  ctx.beginPath();
  ctx.roundRect(
    pad * 0.55,
    Math.max(0, bottom - boxHeight),
    w - pad * 1.1,
    boxHeight + fs * 0.35,
    10 * scale,
  );
  ctx.fill();
  const active = cue.chords
    .filter((c) => c.at <= sourceTime)
    .sort((a, b) => a.at - b.at)
    .at(-1)?.id;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const y = bottom - (lines.length - i - 1) * row;
    ctx.font = `600 ${fs}px Arial, sans-serif`;
    const x = (w - ctx.measureText(line.text).width) / 2;
    ctx.fillStyle = p.style.textColor;
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 4 * scale;
    ctx.fillText(line.text, x, y);
    const events = cue.chords.filter(
      (c) => c.offset >= line.start && (i === lines.length - 1 || c.offset < lines[i + 1].start),
    );
    let previousRight = pad;
    for (const ch of events) {
      ctx.font = `600 ${fs}px Arial, sans-serif`;
      let anchorX = x + ctx.measureText(chars.slice(line.start, ch.offset).join('')).width;
      ctx.font = `700 ${fs * 0.8}px Arial, sans-serif`;
      const cw = ctx.measureText(ch.symbol).width;
      anchorX = Math.min(w - pad - cw, Math.max(pad, anchorX, previousRight));
      previousRight = anchorX + cw + fs * 0.25;
      ctx.fillStyle = p.style.chordColor;
      ctx.globalAlpha = ch.id === active ? 1 : 0.65;
      ctx.fillText(ch.symbol, anchorX, y - fs * 1.35);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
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
  const scale = p.fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  ctx.drawImage(image, (w - iw * scale) / 2, (h - ih * scale) / 2, iw * scale, ih * scale);
  drawOverlay(ctx, p, t, w, h);
}
