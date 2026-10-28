import { z } from 'zod';

const seconds = z.number().finite().min(0).max(86400);
const interval = { start: seconds, end: seconds };
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const chord = z.object({
  id: z.string().max(100),
  symbol: z.string().max(40),
  offset: z.number().int().min(0),
  at: seconds,
});
const cue = z
  .object({
    ...interval,
    id: z.string().max(100),
    text: z.string().max(4000),
    timing: z.enum(['estimate', 'aligned', 'manual']),
    chords: z.array(chord).max(200),
  })
  .refine((c) => c.end > c.start, 'Invalid cue interval');
const snapshot = z.object({
  version: z.literal(1),
  source: z.object({ fingerprint, duration: seconds.positive() }),
  lyrics: z.string().max(100000),
  cues: z.array(cue).min(1).max(1500),
});
export const referenceSchema = z.object({
  version: z.literal(1),
  caseId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  language: z.enum(['en', 'id']),
  kind: z.enum(['spoken', 'singing', 'instrumental']),
  rights: z.string().min(1).max(500),
  sourceFingerprint: fingerprint,
  correctionSeconds: seconds.optional(),
  cues: z
    .array(
      z
        .object({
          ...interval,
          text: z.string().max(4000),
          alignable: z.boolean(),
        })
        .refine((c) => c.end > c.start, 'Invalid reference interval'),
    )
    .min(1)
    .max(1500),
});

type Snapshot = z.infer<typeof snapshot>;
type Reference = z.infer<typeof referenceSchema>;
const differs = (a: number, b: number) => Math.abs(a - b) > 0.001 + 1e-9;

function verifyReference(reference: Reference, draft: Snapshot) {
  if (reference.sourceFingerprint !== draft.source.fingerprint)
    throw new Error('Reference and project source fingerprints differ.');
  if (
    reference.cues.length !== draft.cues.length ||
    reference.cues.some((c, i) => c.text !== draft.cues[i].text)
  )
    throw new Error(
      'Reference must cover every cue in source order, including repeated and instrumental cues.',
    );
  if (
    reference.cues.some((c) => c.end > draft.source.duration) ||
    draft.cues.some((c) => c.end > draft.source.duration)
  )
    throw new Error('Timing exceeds source duration.');
  const ids = draft.cues.flatMap((c) => [c.id, ...c.chords.map((ch) => ch.id)]);
  if (
    new Set(ids).size !== ids.length ||
    draft.cues.some((c) =>
      c.chords.some((ch) => ch.at > draft.source.duration || ch.offset > Array.from(c.text).length),
    )
  )
    throw new Error('Invalid cue identities or chord anchors.');
  if (draft.cues.some((c) => c.timing === 'manual'))
    throw new Error(
      'Use the untouched automatic draft; manual timing cannot count as automatic accuracy.',
    );
  if (reference.cues.some((c) => c.alignable && !c.text.trim()))
    throw new Error('Chord-only cues require manual anchors; mark them non-alignable.');
}

function accuracy(reference: Reference, project: Snapshot, automatic: boolean) {
  const errors: number[] = [];
  let annotated = 0,
    matched = 0,
    within = 0,
    falseAlignments = 0;
  const lines = reference.cues.map((expected, index) => {
    const actual = project.cues[index];
    if (!expected.alignable) {
      if (actual.timing === 'aligned') falseAlignments++;
      return { index, alignable: false, timing: actual.timing };
    }
    annotated++;
    const measured = actual.timing === 'aligned' || (!automatic && actual.timing === 'manual');
    if (measured) matched++;
    const startErrorMs = measured ? (actual.start - expected.start) * 1000 : null;
    const endErrorMs = measured ? (actual.end - expected.end) * 1000 : null;
    for (const error of [startErrorMs, endErrorMs])
      if (error !== null) {
        errors.push(Math.abs(error));
        if (Math.abs(error) <= 500 + 1e-6) within++;
      }
    return { index, alignable: true, timing: actual.timing, startErrorMs, endErrorMs };
  });
  errors.sort((a, b) => a - b);
  const quantile = (q: number) =>
    errors.length ? errors[Math.max(0, Math.ceil(q * errors.length) - 1)] : null;
  const median = errors.length
    ? (errors[Math.floor((errors.length - 1) / 2)] + errors[Math.floor(errors.length / 2)]) / 2
    : null;
  const boundaryCount = annotated * 2;
  const within500msFraction = boundaryCount ? within / boundaryCount : null;
  return {
    annotatedLines: annotated,
    matchedLines: matched,
    coverage: annotated ? matched / annotated : null,
    boundaryCount,
    measuredBoundaries: errors.length,
    boundariesWithin500ms: within,
    within500msFraction,
    candidatePass:
      within500msFraction === null ? null : within500msFraction >= 0.9 && falseAlignments === 0,
    falseAlignments,
    measuredErrorMs: { median, p90: quantile(0.9), max: errors.at(-1) ?? null },
    lines,
  };
}

// Reports contain indices/metrics, not lyric text, local paths, project IDs or media.
export function scoreTiming(rawReference: unknown, rawDraft: unknown, rawCorrected?: unknown) {
  const reference = referenceSchema.parse(rawReference),
    draft = snapshot.parse(rawDraft);
  verifyReference(reference, draft);
  let correction = null;
  if (rawCorrected !== undefined) {
    const corrected = snapshot.parse(rawCorrected);
    if (
      corrected.source.fingerprint !== draft.source.fingerprint ||
      corrected.source.duration !== draft.source.duration ||
      corrected.lyrics !== draft.lyrics ||
      corrected.cues.length !== draft.cues.length ||
      corrected.cues.some(
        (c, i) =>
          c.id !== draft.cues[i].id ||
          c.text !== draft.cues[i].text ||
          c.end > corrected.source.duration ||
          c.chords.length !== draft.cues[i].chords.length ||
          c.chords.some((ch, j) => {
            const old = draft.cues[i].chords[j];
            return (
              ch.id !== old.id ||
              ch.symbol !== old.symbol ||
              ch.offset !== old.offset ||
              ch.at > corrected.source.duration
            );
          }),
      )
    )
      throw new Error(
        'Corrected project must preserve source identity, lyrics, cue order/IDs and chord anchors.',
      );
    const changes = corrected.cues.map((c, i) => {
      const old = draft.cues[i];
      return {
        boundaries: Number(differs(c.start, old.start)) + Number(differs(c.end, old.end)),
        chords: c.chords.filter((ch, j) => differs(ch.at, old.chords[j].at)).length,
      };
    });
    correction = {
      changedLines: changes.filter((c) => c.boundaries || c.chords).length,
      changedBoundaries: changes.reduce((n, c) => n + c.boundaries, 0),
      changedChordTimes: changes.reduce((n, c) => n + c.chords, 0),
      humanReportedSeconds: reference.correctionSeconds ?? null,
      accuracy: accuracy(reference, corrected, false),
    };
  }
  return {
    version: 1,
    kind: 'annotated-timing-evaluation',
    caseId: reference.caseId,
    language: reference.language,
    material: reference.kind,
    rights: reference.rights,
    toleranceMs: 500,
    candidateTarget: 0.9,
    automatic: accuracy(reference, draft, true),
    correction,
    limitations:
      'One annotated case, not corpus/device acceptance. Rights and correction time are human-supplied. Error quantiles cover measured boundaries only; the pass fraction also counts unmatched boundaries as failures.',
  };
}
