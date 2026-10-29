import type { Project } from './project';
import { CANVAS_FONT } from './fonts';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Measure = (text: string, size: number, weight: number) => number;
const layouts = new WeakMap<Project, Map<string, ReturnType<typeof introLayout>>>();

/** Keep every title/artist character, including unbroken names, in safe bounds. */
export function introLayout(p: Project, w: number, h: number, measure: Measure) {
  const wrap = (text: string, size: number, weight: number) => {
    const result: string[] = [];
    let line = '';
    for (const char of Array.from(text)) {
      if (char === '\n' || (line && measure(line + char, size, weight) > w * 0.8)) {
        result.push(line);
        line = '';
      }
      if (char !== '\n') line += char;
    }
    if (line) result.push(line);
    return result;
  };
  const scale = Math.min(w / 1280, h / 720);
  const build = (factor: number) => {
    const rows: {
      text: string;
      size: number;
      weight: number;
      color: string;
      height: number;
      y: number;
    }[] = [];
    for (const [text, size, weight, color] of [
      [p.song.title, 64, 700, '#ffffff'],
      [p.song.artist, 36, 600, '#e3eadc'],
      ['Tutorial Gitar', 30, 600, '#d7f78b'],
    ] as const) {
      const fs = size * scale * factor;
      for (const line of wrap(text, fs, weight))
        rows.push({ text: line, size: fs, weight, color, height: fs * 1.4, y: 0 });
      if (rows.length) rows[rows.length - 1].height += 14 * scale * factor;
    }
    return rows;
  };
  let rows = build(1);
  const height = rows.reduce((sum, r) => sum + r.height, 0);
  if (height > h * 0.7) rows = build((h * 0.7) / height);
  let top = (h - rows.reduce((sum, r) => sum + r.height, 0)) / 2;
  for (const row of rows) {
    row.y = top + row.size;
    top += row.height;
  }
  return rows;
}

/** Same still background and complete text in document and export worker. */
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
  ctx.fillStyle = '#080a08';
  ctx.fillRect(0, 0, w, h);
  if (image && iw > 0 && ih > 0) {
    const scale = Math.max(w / iw, h / ih);
    ctx.drawImage(image, (w - iw * scale) / 2, (h - ih * scale) / 2, iw * scale, ih * scale);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, w, h);
  let entries = layouts.get(p);
  if (!entries) {
    entries = new Map();
    layouts.set(p, entries);
  }
  const key = `${w}:${h}`;
  let rows = entries.get(key);
  if (!rows) {
    rows = introLayout(p, w, h, (text, size, weight) => {
      ctx.font = `${weight} ${size}px ${CANVAS_FONT}`;
      return ctx.measureText(text).width;
    });
    entries.set(key, rows);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const row of rows) {
    ctx.font = `${row.weight} ${row.size}px ${CANVAS_FONT}`;
    ctx.fillStyle = row.color;
    ctx.fillText(row.text, w / 2, row.y);
  }
  ctx.restore();
}
