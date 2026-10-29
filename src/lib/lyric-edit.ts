import type { Cue } from './project';

export function editCueText(cue: Cue, text: string): Cue {
  const before = Array.from(cue.text),
    after = Array.from(text);
  let prefix = 0,
    suffix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix])
    prefix++;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  return {
    ...cue,
    text,
    timing: 'estimate',
    confidence: 0,
    chords: cue.chords.map((ch) => ({
      ...ch,
      offset:
        ch.offset >= before.length - suffix
          ? ch.offset + after.length - before.length
          : ch.offset <= prefix
            ? ch.offset
            : prefix,
    })),
  };
}

/** Monotonic line matching keeps repeated sections deterministic and unchanged anchors stable. */
export function reconcileCues(before: Cue[], after: Cue[]) {
  const grid = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      grid[i][j] =
        before[i].text === after[j].text && !!before[i].textBlock === !!after[j].textBlock
          ? 1 + grid[i + 1][j + 1]
          : Math.max(grid[i + 1][j], grid[i][j + 1]);
  const matches = new Map<number, Cue>();
  let i = 0,
    j = 0;
  while (i < before.length && j < after.length) {
    if (before[i].text === after[j].text && !!before[i].textBlock === !!after[j].textBlock) {
      matches.set(j, before[i]);
      i++;
      j++;
    } else if (grid[i + 1][j] >= grid[i][j + 1]) i++;
    else j++;
  }
  return after.map((cue, index) => {
    const previous = matches.get(index);
    if (!previous) return cue;
    const same =
      JSON.stringify(previous.chords.map((ch) => [ch.symbol, ch.offset])) ===
      JSON.stringify(cue.chords.map((ch) => [ch.symbol, ch.offset]));
    if (same) return { ...previous, section: cue.section };
    return {
      ...cue,
      id: previous.id,
      start: previous.start,
      end: previous.end,
      timing: 'estimate' as const,
      chords: cue.chords.map((ch) => {
        const old = previous.chords.find((c) => c.symbol === ch.symbol && c.offset === ch.offset);
        return old
          ? { ...old }
          : {
              ...ch,
              at:
                previous.start +
                ((previous.end - previous.start) * ch.offset) /
                  Math.max(1, Array.from(cue.text).length),
            };
      }),
    };
  });
}

export function serializeCue(cue: Cue) {
  const chars = Array.from(cue.text);
  let text = '';
  for (let n = 0; n <= chars.length; n++) {
    text += cue.chords
      .filter((ch) => ch.offset === n)
      .map((ch) => `[${ch.symbol}]`)
      .join('');
    if (n < chars.length) text += chars[n];
  }
  return text;
}
