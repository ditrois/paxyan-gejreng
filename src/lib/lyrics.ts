import { id, type Cue, type Project } from './project';

export const example = `Capo fret 2

Intro : F G C 

C   G             Em   Am
selamat tinggal masa lalu..
     F         G        C G
ne suba ngae kenehe metatu..
C      G            Em         Am
depang je ampehang angine ngelalu..
F          G      C
tiang nu liu anak ngugu..

Int. F G Em Am
     F G C..

C               Dm
pejalan tresnane pidan
   F          C
anggon peplajahan..
 F             G          C
apang tusing buin salah jalan..
      Em          F
kal kutang kal engsapang
   G               C
idepang tiang nu bajang
     Am        Dm
nu liu pasti maan
   F      G  C     G
ngalih ne luwungan..

C               Dm
suwud monto meseselan
   F           G
engsapang ne pidan..
  F           G        C
masa depan ne jani kenehang..
     Em       F
nu liu ade bintang
    G             C
bulane masih nu galang
      Am        Dm
sing ade anak nawang
    Dm        G
lemahe mani puan..

Reff :
 C   G             Em   Am
 selamat tinggal masa lalu..
      F         G        C  G
 ne suba ngae kenehe metatu..
 C      G            Em         Am
 depang je ampehang angine ngelalu..
 F          G      C
 tiang nu liu anak ngugu..

         Dm                 G
 jukut gedang metangkih-tangkih
        F         C
 meli buah maan biu..
       Dm             G
 tiang nu nyidaang ngalih
        F    G   C  G
 beli tuah masalalu..

Musik : C G Em Am
        F G C G
        C G Em Am
        F G C G

C               Dm
suwud monto meseselan
   F           G
engsapang ne pidan
  F           G        C
masa depan ne jani kenehang..
     Em       F
nu liu ade bintang
    G             C
bulane masih nu galang
      Am        Dm
sing ade anak nawang
    Dm        G
lemahe mani puan..

Reff :
 C   G             Em   Am
 selamat tinggal masa lalu..
      F         G        C  G
 ne suba ngae kenehe metatu..
 C      G            Em         Am
 depang je ampehang angine ngelalu..
 F          G      C
 tiang nu liu anak ngugu..

 C   G             Em   Am
 selamat tinggal masa lalu..
      F         G        C  G
 ne suba ngae kenehe metatu..
 C      G            Em         Am
 depang je ampehang angine ngelalu..
 F          G      C
 tiang nu liu anak ngugu..

         Dm                 G
 jukut gedang metangkih-tangkih
        F         C
 meli buah maan biu..
       Dm             G
 tiang nu nyidaang ngalih
        F    G   C  G
 beli tuah masalalu..

Outro : F G C..

   --------------
===ORIGINAL CHORD===
   --------------

Intro : G A D..

D   A             F#m  Bm
selamat tinggal masa lalu..
     G         A        D  A
ne suba ngae kenehe metatu..
D      A            F#m        Bm
depang je ampehang angine ngelalu..
G          A      D
tiang nu liu anak ngugu..

Int. G A F#m Bm
     G A D..

D               Em
pejalan tresnane pidan
   G          D
anggon peplajahan..
 G             A          D
apang tusing buin salah jalan..
      F#m         G
kal kutang kal engsapang
   A               D
idepang tiang nu bajang
     Bm        Em
nu liu pasti maan
   G      A  D     A
ngalih ne luwungan..

D               Em
suwud monto meseselan
   G           A
engsapang ne pidan..
  G           A        D
masa depan ne jani kenehang..
     F#m      G
nu liu ade bintang
    A             D
bulane masih nu galang
      Bm        Em
sing ade anak nawang
    Em        A
lemahe mani puan..

Reff :
 D   A             F#m  Bm
 selamat tinggal masa lalu..
      G         A        D  A
 ne suba ngae kenehe metatu..
 D      A            F#m        Bm
 depang je ampehang angine ngelalu..
 G          A      D
 tiang nu liu anak ngugu..

         Em                 A
 jukut gedang metangkih-tangkih
        G         D
 meli buah maan biu..
       Em             A
 tiang nu nyidaang ngalih
        G    A   D  A
 beli tuah masalalu..

Musik : D A F#m Bm
        G A D A
        D A F#m Bm
        G A D A

D               Em
suwud monto meseselan
   G           A
engsapang ne pidan
  G           A        D
masa depan ne jani kenehang..
     F#m      G
nu liu ade bintang
    A             D
bulane masih nu galang
      Bm        Em
sing ade anak nawang
    Em        A
lemahe mani puan..

Reff :
 D   A             F#m  Bm
 selamat tinggal masa lalu..
      G         A        D  A
 ne suba ngae kenehe metatu..
 D      A            F#m        Bm
 depang je ampehang angine ngelalu..
 G          A      D
 tiang nu liu anak ngugu..

 D   A             F#m  Bm
 selamat tinggal masa lalu..
      G         A        D  A
 ne suba ngae kenehe metatu..
 D      A            F#m        Bm
 depang je ampehang angine ngelalu..
 G          A      D
 tiang nu liu anak ngugu..

         Em                 A
 jukut gedang metangkih-tangkih
        G         D
 meli buah maan biu..
       Em             A
 tiang nu nyidaang ngalih
        G    A   D  A
 beli tuah masalalu..

Outro : G A D..
`;
const chord =
  /^[A-G](?:#|b)?(?:(?:maj|min|dim|aug|sus|add|no|m|M)|\d+|[#b]\d+|\([^\]]+\)|[+°ø-])*(?:\/[A-G](?:#|b)?)?$/;
const isChord = (text: string) => chord.test(text.replaceAll('♯', '#').replaceAll('♭', 'b'));
export interface LyricImport {
  sourceText: string;
  subtitleMode?: Project['subtitleMode'];
  cues: Cue[];
  warnings: string[];
  metadata: Partial<Project['song']>;
  review: boolean;
}
// Recognize boundaries only: these rows remain literal text, never chord events.
const instrumentalLabel =
  /^\s*(?:intro|outro|int\.?|interlude|instrumental|musik|music|melodi|melody|solo)(?=\s|:|$)\s*(.*)$/i;
const sectionHeading =
  /^\s*(?:(?:reff|chorus|verse|bridge)(?:\s+\d+)?\s*(?::.*)?|kembali ke reff)\s*$/i;
const chordOnlyRow = (line: string) => {
  const tokens = line
    .trim()
    .split(/[\s|,;.:…–—-]+/)
    .filter(Boolean);
  return (
    tokens.length > 0 &&
    tokens.every(
      (token) =>
        isChord(token) ||
        (token.startsWith('(') && token.endsWith(')') && isChord(token.slice(1, -1))),
    )
  );
};
const instrumentalHeading = (line: string) => {
  const match = instrumentalLabel.exec(line);
  // A lyric such as "music brings us home" is ordinary text. A colon makes
  // a heading explicit; otherwise accept only a bare label or chord payload.
  return !!match && (!match[1] || match[1].startsWith(':') || chordOnlyRow(match[1]));
};
export function parseTextSubtitles(raw: string, seconds: number): LyricImport {
  const blocks: string[] = [];
  let rows: string[] = [];
  const flush = () => {
    if (rows.length) blocks.push(rows.join('\n'));
    rows = [];
  };
  const lines = raw.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Paragraph spacing belongs to the unchanged source sheet, not to the
    // subtitle row budget. A blank between pairs must not create a one-pair cue.
    if (!line.trim()) continue;
    if (instrumentalHeading(line)) {
      flush();
      rows.push(line);
      // Continuations belong to this instrumental section, not the next verse.
      // Stop before a chord row followed by lyrics, even with no blank separator.
      while (i + 1 < lines.length && chordOnlyRow(lines[i + 1])) {
        const following = lines[i + 2];
        if (
          following?.trim() &&
          !chordOnlyRow(following) &&
          !instrumentalHeading(following) &&
          !sectionHeading.test(following)
        )
          break;
        rows.push(lines[++i]);
        if (rows.length === 4) flush();
      }
      flush();
      continue;
    }
    // Other section labels stand alone. Never expand repeats or rewrite text.
    if (sectionHeading.test(line)) {
      flush();
      blocks.push(line);
      continue;
    }
    rows.push(line);
    if (rows.length === 4) flush();
  }
  flush();
  if (blocks.length > 1500 || blocks.some((text) => text.length > 4000))
    throw new Error('Split long input into at most 1,500 subtitles of 4,000 characters each.');
  const step = Math.max(0.01, seconds) / Math.max(1, blocks.length);
  return {
    sourceText: raw,
    subtitleMode: 'text',
    metadata: {},
    warnings: [],
    review: false,
    cues: blocks.map((text, i) => ({
      id: id(),
      text,
      textBlock: true,
      chords: [],
      section: '',
      start: i * step,
      end: (i + 1) * step,
      timing: 'estimate',
      confidence: 0,
    })),
  };
}
export const parseSubtitles = (raw: string, seconds: number, mode: Project['subtitleMode']) =>
  mode === 'text' ? parseTextSubtitles(raw, seconds) : parseLyrics(raw, seconds);
export function parseLyrics(raw: string, seconds: number): LyricImport {
  const lines = raw.replace(/\r/g, '').split('\n');
  const warnings: string[] = [],
    metadata: Partial<Project['song']> = {};
  const result: { text: string; chords: Cue['chords']; section: string }[] = [];
  let section = '',
    review = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (!line.trim()) continue;
    const directive = line.match(/^\s*\{(title|t|key|capo):\s*(.*?)\}\s*$/i);
    if (directive) {
      const name = directive[1].toLowerCase(),
        value = directive[2];
      if (name === 'capo') {
        if (/^\d+$/.test(value) && Number(value) <= 24) metadata.capo = Number(value);
        else {
          warnings.push(
            'Capo must be a whole number from 0 to 24; the directive remains editable text.',
          );
          review = true;
        }
      } else metadata[name === 't' ? 'title' : (name as 'title' | 'key')] = value;
      if (name !== 'capo' || metadata.capo !== undefined) continue;
    }
    const label = line.match(
      /^\s*\[((?:verse|chorus|bridge|intro|outro|instrumental)[^\]]*)\]\s*$/i,
    );
    const block = line.match(/^\s*\{(start_of_|end_of_)(chorus|verse|bridge)\}\s*$/i);
    if (label) {
      section = label[1];
      continue;
    }
    if (block) {
      section = block[1].toLowerCase() === 'start_of_' ? block[2] : '';
      continue;
    }
    if (/^\s*\{/.test(line)) {
      warnings.push('An unsupported or malformed directive remains editable lyric text.');
      review = true;
    }
    const tokens = line.trim().split(/\s+/);
    const bare = !line.includes('[') && tokens.length > 0 && tokens.every(isChord);
    const next = lines[i + 1];
    if (
      bare &&
      next?.trim() &&
      !next.trim().split(/\s+/).every(isChord) &&
      !/^\s*[\[{]/.test(next)
    ) {
      const lyric = lines[++i];
      const chords = [...line.matchAll(/\S+/g)].map((match) => ({
        id: id(),
        symbol: match[0],
        offset: Math.min(Array.from(lyric).length, Array.from(line.slice(0, match.index)).length),
        at: 0,
      }));
      result.push({ text: lyric, chords, section });
      warnings.push(
        'Chords above lyrics detected. Your original spacing and line breaks are preserved.',
      );
      review = true;
      continue;
    }
    if (bare) {
      result.push({
        text: '',
        chords: tokens.map((symbol) => ({ id: id(), symbol, offset: 0, at: 0 })),
        section,
      });
      review = true;
      warnings.push('A chord-only row was preserved for instrumental timing.');
      continue;
    }
    let text = '',
      cursor = 0;
    const chords: Cue['chords'] = [];
    for (const match of line.matchAll(/\[([^\]]+)\]/g)) {
      text += line.slice(cursor, match.index);
      const symbol = match[1];
      if (!isChord(symbol)) {
        warnings.push(`Check chord “${symbol}”; it has been preserved.`);
        review = true;
      }
      chords.push({ id: id(), symbol, offset: Array.from(text).length, at: 0 });
      cursor = match.index! + match[0].length;
    }
    text += line.slice(cursor);
    if (/[\[\]]/.test(text)) {
      warnings.push('Empty or unmatched chord brackets were kept as editable lyric text.');
      review = true;
    }
    if (text.trim() || chords.length) result.push({ text, chords, section });
  }
  if (
    result.length > 1500 ||
    result.some(
      (row) =>
        row.text.length > 4000 ||
        row.chords.length > 200 ||
        row.chords.some((ch) => ch.symbol.length > 40),
    )
  )
    throw new Error(
      'Split long input into at most 1,500 cues, 4,000 characters per cue and 200 chords with labels up to 40 characters.',
    );
  const step = Math.max(0.01, seconds) / Math.max(1, result.length);
  const cues = result.map((row, i): Cue => ({
    id: id(),
    text: row.text,
    section: row.section,
    start: i * step,
    end: (i + 1) * step,
    timing: 'estimate',
    confidence: 0,
    chords: row.chords.map((ch, j) => ({
      ...ch,
      at:
        i * step +
        (row.text.length
          ? ch.offset / Array.from(row.text).length
          : j / Math.max(1, row.chords.length)) *
          step,
    })),
  }));
  return {
    sourceText: raw,
    subtitleMode: 'chords',
    cues,
    warnings: [...new Set(warnings)],
    metadata,
    review,
  };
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
    [
      ...(c.textBlock
        ? c.text
            .split('\n')
            .filter((line) => !line.trim().replaceAll('**', '').split(/\s+/).every(isChord))
            .join('\n')
        : c.text
      ).matchAll(/\S+/g),
    ]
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
