import { parseLyrics, parseTextSubtitles } from './lyrics';
import { type Cue, type Project, projectSchema } from './project';

const signature = (cue: Cue) =>
  JSON.stringify([cue.text, cue.chords.map((c) => [c.symbol, c.offset])]);
function editedSheet(cues: Cue[]) {
  return cues
    .map((cue) => {
      if (!cue.chords.length) return cue.text;
      let above = '';
      for (const chord of [...cue.chords].sort((a, b) => a.offset - b.offset)) {
        above +=
          ' '.repeat(Math.max(above ? 1 : 0, chord.offset - Array.from(above).length)) +
          chord.symbol;
      }
      return above + (cue.text ? '\n' + cue.text : '');
    })
    .join('\n');
}

/** Upgrade all editor entry points, keeping the complete old subtitle data in
 * the portable project. No source media, clips, framing or audio are changed. */
export function plainProject(before: Project): Project {
  const textMode =
    before.subtitleMode === 'text' && before.cues.every((c) => c.textBlock && !c.chords.length);
  const seconds = before.source?.duration ?? Math.max(0.01, ...before.cues.map((c) => c.end));
  let source = before.lyrics;
  let regrouped: Cue[] | undefined;
  if (textMode) {
    // Repair automatically imported one-pair blocks from older builds. Direct
    // text/timing edits and deliberate splits are left alone. Exact row-stream
    // equality also prevents restoring stale source wording over saved edits.
    if (!before.cues.length || before.cues.some((c) => c.timing === 'manual')) return before;
    try {
      regrouped = parseTextSubtitles(source, seconds).cues;
    } catch {
      return before;
    }
    const rows = (cues: Cue[]) => cues.flatMap((c) => c.text.split('\n'));
    if (
      JSON.stringify(rows(before.cues)) !== JSON.stringify(rows(regrouped)) ||
      JSON.stringify(before.cues.map((c) => c.text)) ===
        JSON.stringify(regrouped.map((c) => c.text))
    )
      return before;
  }
  let parsed: Cue[] = [];
  try {
    parsed = parseLyrics(source, seconds).cues;
  } catch {
    /* Use the current edited cues below. */
  }
  // Direct cue edits/splits can differ from the original import sheet. Retain
  // that current visible wording instead of silently reverting those edits.
  if (
    !textMode &&
    before.cues.length &&
    (parsed.length !== before.cues.length ||
      parsed.some((c, i) => signature(c) !== signature(before.cues[i])))
  )
    source = editedSheet(before.cues);
  let cues: Cue[];
  try {
    if (source.length > 100_000) throw new Error('Source exceeds text limit');
    cues = regrouped ?? parseTextSubtitles(source, seconds).cues;
  } catch {
    // Retain the complete original and require smaller blocks rather than
    // hanging recovery or silently truncating existing subtitles.
    source = before.lyrics;
    cues = [];
  }
  let cursor = 0;
  // Text-only upgrades share an exact row stream: map by row position so
  // repeated wording retains the correct original source interval.
  const oldRows = textMode ? before.cues.flatMap((c) => c.text.split('\n').map(() => c)) : [];
  for (const cue of cues) {
    const rows = cue.text.split('\n').map((s) => s.trim());
    const matched: Cue[] = [];
    let next = cursor;
    if (textMode) {
      matched.push(...oldRows.slice(cursor, cursor + rows.length));
      next += rows.length;
    } else {
      for (const row of rows) {
        const index = before.cues.findIndex((old, i) => i >= next && old.text.trim() === row);
        if (index >= 0) {
          matched.push(before.cues[index]);
          next = index + 1;
        }
      }
    }
    if (matched.length) {
      cue.start = Math.min(...matched.map((c) => c.start));
      cue.end = Math.max(...matched.map((c) => c.end));
      cursor = next;
    }
  }
  return projectSchema.parse({
    ...before,
    lyrics: source,
    subtitleMode: 'text',
    cues,
    revision: Math.min(1_000_000_000, before.revision + 1),
    originalProject:
      before.originalProject ??
      (before.cues.length || before.lyrics.trim() ? JSON.stringify(before) : undefined),
  });
}

export function originalProject(project: Project): Project | null {
  if (!project.originalProject) return null;
  return projectSchema.parse(JSON.parse(project.originalProject));
}
