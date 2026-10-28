import { id, type Cue } from './project';

export const example = `[C]A little light across the [G]water\n[Am]A melody to bring us [F]home\n[C]Every string becomes a [G]story\n[F]Every note a place to [C]go`;
const chord =
  /^[A-G](?:#|b)?(?:m(?:aj)?|M|dim|aug|sus|add)?[0-9]*(?:\([^\]]*\))?(?:\/[A-G](?:#|b)?)?$/;
export function parseLyrics(raw: string, seconds: number): { cues: Cue[]; warnings: string[] } {
  const lines = raw.replace(/\r/g, '').split('\n');
  const warnings: string[] = [];
  const result: { text: string; chords: Cue['chords'] }[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (
      !line.trim() ||
      /^\s*\{.*\}\s*$/.test(line) ||
      /^\s*\[(?:verse|chorus|bridge|intro|outro|instrumental)[^\]]*\]\s*$/i.test(line)
    )
      continue;
    const tokens = line.trim().split(/\s+/);
    if (
      !line.includes('[') &&
      tokens.length &&
      tokens.every((t) => chord.test(t)) &&
      lines[i + 1]?.trim()
    ) {
      const lyric = lines[++i];
      const events: { symbol: string; offset: number }[] = [];
      for (const match of line.matchAll(/\S+/g))
        events.push({
          symbol: match[0],
          offset: Math.min(Array.from(lyric).length, Array.from(line.slice(0, match.index)).length),
        });
      result.push({ text: lyric, chords: events.map((e) => ({ ...e, id: id(), at: 0 })) });
      warnings.push('Converted chords above lyrics. Check their word anchors in the preview.');
      continue;
    }
    let text = '';
    const chords: Cue['chords'] = [];
    let cursor = 0;
    for (const match of line.matchAll(/\[([^\]]+)\]/g)) {
      text += line.slice(cursor, match.index);
      const symbol = match[1];
      if (!chord.test(symbol)) warnings.push(`Check chord “${symbol}”; it has been preserved.`);
      chords.push({ id: id(), symbol, offset: Array.from(text).length, at: 0 });
      cursor = match.index! + match[0].length;
    }
    text += line.slice(cursor);
    if (line.includes('[') && !line.includes(']'))
      warnings.push('An unmatched bracket was kept as lyric text.');
    if (text.trim() || chords.length) result.push({ text, chords });
  }
  const step = Math.max(0.01, seconds) / Math.max(1, result.length);
  const cues = result.map((r, i): Cue => ({
    id: id(),
    text: r.text,
    start: i * step,
    end: (i + 1) * step,
    timing: 'estimate',
    confidence: 0,
    chords: r.chords.map((c) => ({
      ...c,
      at: i * step + (Array.from(r.text).length ? c.offset / Array.from(r.text).length : 0) * step,
    })),
  }));
  return { cues, warnings: [...new Set(warnings)] };
}

export interface Word {
  text: string;
  start: number;
  end: number;
}
const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
export function alignWords(cues: Cue[], words: Word[]): Cue[] {
  const lyric = cues.flatMap((c, ci) =>
    [...c.text.matchAll(/\S+/g)]
      .map((m) => ({ text: norm(m[0]), ci, offset: Array.from(c.text.slice(0, m.index)).length }))
      .filter((w) => w.text),
  );
  const heard = words
    .map((w) => ({ ...w, text: norm(w.text) }))
    .filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start);
  if (lyric.length > 2500 || heard.length > 5000)
    throw new Error(
      'Too many words for this local alignment. Split the project into shorter takes.',
    );
  const n = lyric.length,
    m = heard.length;
  const grid = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = 0; i <= n; i++) grid[i][0] = i;
  for (let j = 0; j <= m; j++) grid[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      grid[i][j] = Math.min(
        grid[i - 1][j] + 1,
        grid[i][j - 1] + 1,
        grid[i - 1][j - 1] + (lyric[i - 1].text === heard[j - 1].text ? 0 : 1),
      );
    }
  const matches = new Map<number, Word>();
  let i = n,
    j = m;
  while (i && j) {
    if (grid[i][j] === grid[i - 1][j - 1] + (lyric[i - 1].text === heard[j - 1].text ? 0 : 1)) {
      if (lyric[i - 1].text === heard[j - 1].text) matches.set(i - 1, heard[j - 1]);
      i--;
      j--;
    } else if (grid[i][j] === grid[i - 1][j] + 1) i--;
    else j--;
  }
  return cues.map((cue, ci) => {
    const indices = lyric.map((w, k) => ({ ...w, k })).filter((w) => w.ci === ci);
    const linked = indices.filter((w) => matches.has(w.k));
    const confidence = linked.length / Math.max(1, indices.length);
    if (!linked.length || confidence < 0.6 || cue.timing === 'manual')
      return { ...cue, confidence };
    const start = matches.get(linked[0].k)!.start;
    const end = matches.get(linked.at(-1)!.k)!.end;
    return {
      ...cue,
      start,
      end,
      confidence,
      timing: 'aligned',
      chords: cue.chords.map((ch) => {
        const anchor = [...linked].reverse().find((w) => w.offset <= ch.offset) ?? linked[0];
        return { ...ch, at: matches.get(anchor.k)!.start };
      }),
    };
  });
}
