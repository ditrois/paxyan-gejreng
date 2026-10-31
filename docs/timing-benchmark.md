# Historical annotated timing benchmark

Auto-sync is deferred at the user's request (2026-10-31). The shipped editor only supports manual timing. Its inference worker/SDK/runtime and browser smoke runner have been removed. This developer-only scorer can still evaluate saved historical automatic drafts; the earlier inference workflow described below is archival and cannot be run in the current editor. No singing accuracy gate is claimed as accepted.

Use Node 24. The retained scorer processes local JSON files and adds no application database or inference service. A passing synthetic scorer test or two spoken matches does not establish singing accuracy.

## Prepare independent references

For each rights-cleared recording, retain the media locally and save its matching ChordPro lyrics as UTF-8 text. Include repeated verses/choruses in source order. Represent chord-only passages as cues; silence with no supplied cue needs no fabricated lyric. Open the source in a fresh project, apply the lyrics and save JSON to obtain the source fingerprint and exact parsed cue texts/order. Do not manually time this automatic-draft project.

Independently listen to the original source and annotate the first/last audible sung word of every lyric line, in source seconds, before looking at model timings. Use one consistent annotation convention across cases and a second reviewer where available. Do not copy model output into the reference. Include every parsed cue, even unmatched, repeated and instrumental cues. Chord-only cues require manual anchors: mark them `alignable: false`. Mark lyrics absent from the recording non-alignable too, so fabricated matches are counted. Record source/licensing permission in `rights`; this statement is supplied by the evaluator, not verified by the tool.

Create a reference JSON with this structure (the values below are a **template**, not measured evidence):

```json
{
  "version": 1,
  "caseId": "id-guitar-01",
  "language": "id",
  "kind": "singing",
  "rights": "Replace with recording ownership or permission/license and source attribution",
  "sourceFingerprint": "0000000000000000000000000000000000000000000000000000000000000000",
  "cues": [
    { "text": "Replace with exact parsed lyric text", "start": 2.1, "end": 4.8, "alignable": true },
    { "text": "", "start": 5.0, "end": 6.0, "alignable": false }
  ]
}
```

Replace the fingerprint with `source.fingerprint` from the saved source project. `language` is `en` or `id`; `kind` is `spoken`, `singing` or `instrumental`. Cue intervals must be positive and within source duration. A case ID uses 1–80 ASCII letters, numbers, hyphens or underscores. Choose a non-personal case ID and public rights attribution because both appear in the metrics report.

## Historical inference evidence

The former browser runner is removed with Auto-sync. Recorded spoken-model results remain under `docs/evidence/` and in the Git history; they do not prove singing accuracy or current feature support. Do not run old inference commands against the current manual-only editor.

## Measure correction effort

Open one untouched draft JSON in the editor, relink its original source, and correct line/chord timing without changing text, cue order/IDs or chord anchors. Save a separate corrected JSON. Time the human correction session yourself; optionally add `correctionSeconds` to the reference. Missing duration is reported as unknown, not zero.

```sh
npm run benchmark:timing -- /absolute/reference.json /absolute/draft.json /absolute/corrected.json
```

Omit the corrected file to score only the draft. For a clean JSON file without npm's command banner, use `node scripts/score-timing.mjs` with the same arguments and redirect stdout locally. Input SHA-256 values identify the exact reference/draft/corrected bytes. Source fingerprints, complete ordered cue text and stable identities prevent comparing a different take or selecting only the easy lines. A draft with manually timed cues is rejected. Corrected data must preserve lyrics/chord identities and source fingerprint/duration; clip/framing changes do not affect source-time scoring.

The report contains:

- Coverage and signed start/end errors for each alignable line; estimates have null errors and count as unmatched.
- The fraction of **all annotated alignable boundaries** within inclusive ±500 ms. Both start and end count; unmatched boundaries count as failures. The candidate is ≥90% with zero false alignments on non-alignable cues. No annotated boundaries yields an unknown result, not a pass.
- Median/p90/maximum absolute errors for measured boundaries only. The median averages the middle pair for even samples; p90 uses nearest rank. Read these alongside coverage and the full-boundary fraction.
- False automatic alignments on non-alignable cues, including chord-only material.
- Changed line/boundary/chord-time counts above 1 ms, human-reported correction seconds, and separate corrected accuracy. Uncorrected estimates remain unmatched. Editing counts do not measure elapsed human effort.

## Acceptance record

Collect at least three representative real tutorial cases covering English and Indonesian singing with guitar, repeats, intros and instrumental material. Record browser/version, OS, physical device/RAM/GPU, annotation convention/review, licensing, cold/offline inference, download/cache size, peak-memory method, line errors, correction effort and actual preview/export feedback. Use the separate export benchmark for export-resource measurements. Do not average away a failing language/material/device: report per-case results and supported/degraded cases before reconsidering Auto-sync (#3/#9); manual-workflow creator/device acceptance remains on #21/#23. Keep raw media, references and project files out of Git and public issue attachments unless sharing is authorized.

The editor now has only plain text subtitle blocks. References for new runs describe each complete block (up to four rows) and its outer start/end boundaries, not separate chord events. Old project data is archived automatically when opened; the original can be downloaded for historical analysis. A current reference must match the exact text-block sequence produced by the editor.
