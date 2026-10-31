import type { Project } from './project';
import { CANVAS_FONT } from './fonts';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Measure = (text: string, size: number, weight: number) => number;
type Row = {
  role: 'title' | 'artist' | 'label';
  text: string;
  size: number;
  weight: number;
  color: string;
  x: number;
  y: number;
};
const layouts = new WeakMap<Project, Map<string, ReturnType<typeof introLayout>>>();

/** Word-aware wrapping retains every character, falling back to character
 * breaks for long unbroken names. Fit the complete title/artist, never ellipses. */
export function introLayout(p: Project, w: number, h: number, measure: Measure) {
  const scale = h > w ? w / 720 : h / 720;
  const x = w * 0.065;
  const width = w * (h > w ? 0.87 : 0.79);
  const gutter = 64 * scale;
  const wrap = (text: string, size: number, weight: number, limit: number) => {
    const result: string[] = [];
    let line = '';
    for (const char of Array.from(text)) {
      if (char === '\n') {
        result.push(line);
        line = '';
        continue;
      }
      while (line && measure(line + char, size, weight) > limit) {
        const chars = Array.from(line);
        let cut = chars.length;
        for (let i = chars.length - 1; i > 0; i--) {
          if (/\s/.test(chars[i])) {
            cut = i + 1;
            break;
          }
        }
        result.push(chars.slice(0, cut).join(''));
        line = chars.slice(cut).join('');
      }
      line += char;
    }
    if (line) result.push(line);
    return result;
  };
  const labelSize = 64 * scale;
  const labelPadding = { x: 28 * scale, y: 14 * scale };
  const label = wrap('Tutorial Chord Guitar', labelSize, 900, width - labelPadding.x * 2);
  const badgeHeight = label.length * labelSize * 1.2 + labelPadding.y * 2;
  const gap = 26 * scale;
  const build = (factor: number) => {
    const titleSize = 112 * scale * factor;
    const artistSize = 96 * scale * factor;
    const title = wrap(p.song.title, titleSize, 900, width);
    const artist = wrap(p.song.artist, artistSize, 900, width - gutter);
    const titleHeight = title.length * titleSize * 1.12;
    const artistHeight = artist.length * artistSize * 1.3;
    const height = badgeHeight + gap + titleHeight + gap + artistHeight;
    return { titleSize, artistSize, title, artist, titleHeight, height };
  };
  let fitted = build(1);
  if (fitted.height > h * 0.8) {
    let low = 0.03,
      high = 1;
    fitted = build(low);
    for (let n = 0; n < 16; n++) {
      const factor = (low + high) / 2,
        candidate = build(factor);
      if (candidate.height <= h * 0.8) {
        low = factor;
        fitted = candidate;
      } else high = factor;
    }
  }
  const top = (h - fitted.height) / 2;
  const badge = {
    x,
    y: top,
    width: Math.max(...label.map((text) => measure(text, labelSize, 900))) + labelPadding.x * 2,
    height: badgeHeight,
  };
  const rows: Row[] = label.map((text, i) => ({
    role: 'label',
    text,
    size: labelSize,
    weight: 900,
    color: '#15200d',
    x: x + labelPadding.x,
    y: top + labelPadding.y + labelSize * (0.96 + i * 1.2),
  }));
  const titleTop = top + badgeHeight + gap;
  fitted.title.forEach((text, i) =>
    rows.push({
      role: 'title',
      text,
      size: fitted.titleSize,
      weight: 900,
      color: '#ffffff',
      x,
      y: titleTop + fitted.titleSize * (0.94 + i * 1.12),
    }),
  );
  const artistTop = titleTop + fitted.titleHeight + gap;
  fitted.artist.forEach((text, i) =>
    rows.push({
      role: 'artist',
      text,
      size: fitted.artistSize,
      weight: 900,
      color: '#d7f78b',
      x: x + gutter,
      y: artistTop + fitted.artistSize * (0.96 + i * 1.3),
    }),
  );
  return {
    rows,
    badge,
    accent: { x, y: artistTop + fitted.artistSize * 0.52, width: 36 * scale, height: 6 * scale },
    scale,
  };
}

/** One design shared by preview, worker video export and the PNG thumbnail. */
export function drawIntro(
  ctx: Context,
  p: Project,
  image: CanvasImageSource | OffscreenCanvas | null,
  iw: number,
  ih: number,
  w: number,
  h: number,
) {
  ctx.save();
  ctx.fillStyle = '#090b0e';
  ctx.fillRect(0, 0, w, h);
  if (image && iw > 0 && ih > 0) {
    const scale = Math.max(w / iw, h / ih);
    ctx.drawImage(image, (w - iw * scale) / 2, (h - ih * scale) / 2, iw * scale, ih * scale);
  }
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgba(7,10,13,0.95)');
  shade.addColorStop(0.48, 'rgba(7,10,13,0.82)');
  shade.addColorStop(0.82, 'rgba(7,10,13,0.3)');
  shade.addColorStop(1, 'rgba(7,10,13,0.12)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const vignette = ctx.createLinearGradient(0, 0, 0, h);
  vignette.addColorStop(0, 'rgba(0,0,0,0.15)');
  vignette.addColorStop(0.45, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  let entries = layouts.get(p);
  if (!entries) {
    entries = new Map();
    layouts.set(p, entries);
  }
  const key = `${w}:${h}`;
  let layout = entries.get(key);
  if (!layout) {
    layout = introLayout(p, w, h, (text, size, weight) => {
      ctx.font = `${weight} ${size}px ${CANVAS_FONT}`;
      return ctx.measureText(text).width;
    });
    entries.set(key, layout);
  }
  const { badge, accent, scale } = layout;
  ctx.fillStyle = '#d7f78b';
  ctx.beginPath();
  ctx.roundRect(badge.x, badge.y, badge.width, badge.height, 12 * scale);
  ctx.fill();
  if (p.song.artist) ctx.fillRect(accent.x, accent.y, accent.width, accent.height);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const row of layout.rows) {
    ctx.font = `${row.weight} ${row.size}px ${CANVAS_FONT}`;
    ctx.fillStyle = row.color;
    ctx.shadowColor = row.role === 'label' ? 'transparent' : 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = row.role === 'label' ? 0 : 10 * scale;
    ctx.shadowOffsetY = row.role === 'label' ? 0 : 3 * scale;
    ctx.fillText(row.text, row.x, row.y);
  }
  ctx.restore();
}
