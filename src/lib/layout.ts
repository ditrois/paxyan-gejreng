import type { Cue, Project } from './project';

type Measure = (text: string, size: number, weight: number, mono?: boolean) => number;
type Row = {
  text: string;
  start: number;
  x: number;
  y: number;
  height: number;
  chords: { id: string; symbol: string; x: number; y: number }[];
};
export function overlayLayout(p: Project, cue: Cue, w: number, h: number, measure: Measure) {
  if (cue.textBlock) {
    const lines = cue.text.split(/\r\n|\r|\n/).map((line) => {
      let result = '',
        column = 0;
      for (const char of line) {
        const text = char === '\t' ? ' '.repeat(8 - (column % 8)) : char;
        result += text;
        column += Array.from(text).length;
      }
      return result;
    });
    const scale = h / 720,
      pad = w * 0.05;
    const requested = p.style.fontSize * scale;
    const width = Math.max(1, ...lines.map((line) => measure(line, requested, 600, true)));
    const maxHeight = Math.min(h * 0.6, h - p.style.bottom * scale - 35 * scale);
    const size = Math.min(
      requested,
      (requested * (w - 2 * pad)) / width,
      maxHeight / (lines.length * 1.45 + 0.8),
    );
    const contentWidth = Math.max(0, ...lines.map((line) => measure(line, size, 600, true)));
    const height = size * (lines.length * 1.45 + 0.8),
      bottom = h - p.style.bottom * scale;
    const x = (w - contentWidth) / 2;
    return {
      rows: lines.map((text, index): Row => ({
        text,
        start: 0,
        x,
        y: bottom - height + size * (1.25 + index * 1.45),
        height: size * 1.45,
        chords: [],
      })),
      fontSize: size,
      warnings:
        size < 12 * scale
          ? [
              'This text block is very wide. Shorten its rows or use a wider output for readable text.',
            ]
          : [],
      box: { x: pad * 0.55, y: bottom - height, width: w - pad * 1.1, height: height + size * 0.1 },
    };
  }
  const scale = h / 720,
    pad = w * 0.05,
    maxHeight = Math.max(40 * scale, Math.min(h * 0.6, h - p.style.bottom * scale - 35 * scale));
  const build = (size: number) => {
    const chars = Array.from(cue.text),
      parts: { text: string; start: number }[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = start + 1;
      while (
        end < chars.length &&
        measure(chars.slice(start, end + 1).join(''), size, 600) <= w - 2 * pad
      )
        end++;
      if (end < chars.length) {
        const spaces = chars
          .slice(start, end)
          .map((c, n) => (/\s/.test(c) ? n + start : -1))
          .filter((n) => n > start);
        if (spaces.length) end = spaces.at(-1)!;
      }
      parts.push({ text: chars.slice(start, end).join('').trimEnd(), start });
      start = end;
      while (start < chars.length && /\s/.test(chars[start])) start++;
    }
    if (!parts.length) parts.push({ text: '', start: 0 });
    const warnings = new Set<string>();
    const rows: Row[] = parts.map((part, index) => {
      const x = (w - measure(part.text, size, 600)) / 2;
      const lanes: { left: number; right: number }[][] = [];
      const chords: Row['chords'] = [];
      for (const ch of cue.chords.filter(
        (c) =>
          c.offset >= part.start &&
          (index === parts.length - 1 || c.offset < parts[index + 1].start),
      )) {
        const width = measure(ch.symbol, size * 0.8, 700),
          ideal = x + measure(chars.slice(part.start, ch.offset).join(''), size, 600);
        const left = Math.max(pad, Math.min(w - pad - width, ideal));
        if (Math.abs(left - ideal) > 2 * scale)
          warnings.add(
            'A chord label reached the safe margin. Review its word anchor or split this cue.',
          );
        if (width > w - 2 * pad) {
          warnings.add('A chord is wider than the canvas. Shorten its label.');
          continue;
        }
        let lane = lanes.findIndex((items) =>
          items.every((i) => left + width + size * 0.2 <= i.left || left >= i.right + size * 0.2),
        );
        if (lane < 0) lane = lanes.length;
        if (lane >= 4) {
          warnings.add(
            'Crowded chord anchors exceed four lanes. Split this cue or separate the events.',
          );
          continue;
        }
        (lanes[lane] ??= []).push({ left, right: left + width });
        chords.push({ id: ch.id, symbol: ch.symbol, x: left, y: -size * (1.35 + lane * 1.05) });
      }
      return { ...part, x, y: 0, height: size * (1.6 + Math.max(1, lanes.length) * 1.05), chords };
    });
    return {
      rows,
      warnings,
      height: rows.reduce((sum, r) => sum + r.height, 0) + size * 0.8,
      size,
    };
  };
  let result = build(p.style.fontSize * scale);
  if (result.height > maxHeight) {
    result = build(Math.max(16 * scale, (result.size * maxHeight) / result.height));
    result.warnings.add('Font size was reduced to fit this cue.');
  }
  const rows: Row[] = [];
  let used = result.size * 0.8;
  for (const row of result.rows) {
    if (used + row.height > maxHeight && rows.length) {
      result.warnings.add('This cue exceeds the visible area. Split it into shorter cues.');
      break;
    }
    rows.push(row);
    used += row.height;
  }
  if (rows.length < result.rows.length) {
    const last = rows.at(-1)!;
    last.text = last.text.slice(0, Math.max(0, last.text.length - 1)) + '…';
  }
  const bottom = h - p.style.bottom * scale;
  let cursor = bottom - used + result.size * 0.4;
  for (const row of rows) {
    row.y = cursor + row.height - result.size * 0.35;
    row.chords = row.chords.map((ch) => ({ ...ch, y: row.y + ch.y }));
    cursor += row.height;
  }
  return {
    rows,
    fontSize: result.size,
    warnings: [...result.warnings],
    box: {
      x: pad * 0.55,
      y: bottom - used,
      width: w - pad * 1.1,
      height: used + result.size * 0.35,
    },
  };
}
