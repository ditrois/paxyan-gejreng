# Product workflow and screens

Chordcut turns one local original/already edited guitar tutorial video plus supplied lyrics/chords into a locally exported video with bottom overlays. It preserves existing source edits. The application has no backend, account system, database (including IndexedDB), uploads or telemetry. The current beta is public; editing and exporting require no application account.

## Screen wireframe

```text
┌───────────────────────────────────────────────────────────────────┐
│ Chordcut  / Project name       Saved locally   Help   Save  Export │
├──────────────────────┬────────────────────────────────────────────┤
│ Source / Relink       │ Native video + shared Canvas overlay       │
│ Open / New / Library  │                                            │
│ Lyrics | Style |Video │ Lyrics on bottom; chords above their words │
│                      ├────────────────────────────────────────────┤
│ Text, timing review,  │ Play / Seek / Output duration              │
│ metadata / framing / ├────────────────────────────────────────────┤
│ audio / local caches │ Edited clips | Source lyric/chord timing   │
│                      │ Zoom, waveform, drag handles, undo/redo     │
└──────────────────────┴────────────────────────────────────────────┘
```

The sidebar becomes a stacked layout on narrow screens. Desktop is the processing target; a responsive layout does not establish mobile codec/memory support.

| State / surface    | User action and resulting behavior                                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Startup/recovery   | Wait for the last complete local manifest. No edits/import can race startup. Recovered media needs reselection.                                                                                                 |
| New / library      | Create/rename a project, open a JSON backup or on-device copy, remove an inactive local copy. Downloaded/original files remain on disk.                                                                         |
| Source / relink    | Pick/drop a supported file; metadata, orientation, three thumbnails and waveform appear. A full-file fingerprint verifies relinks. A changed file requires an explicit timing-reset decision.                   |
| Lyrics import      | Paste literal text and apply it directly as four-row subtitle blocks. There is no conversion dialog or format selector. Old projects are upgraded before display, with a complete downloadable original backup. |
| Review needed      | New intervals use estimated spacing and need manual review against the performance. Original text/spacing is preserved; no model is downloaded or run.                                                          |
| Timing editor      | Play the original source, including removed material; drag/resize whole subtitle blocks, tap, split between pairs, merge within four rows, offset and type start/end times.                                     |
| Video/style editor | Reorder/trim/split/repeat/delete source ranges, frame/crop/zoom, adjust audio and overlay readability. Each drag is one undo step.                                                                              |
| Save               | Autosave committed manifests locally; report failed/conflicting writes and retain session work. Download portable JSON independently of browser recovery. Pending unapplied text must be applied before saving. |
| Export dialog      | Probe real codecs, choose format/resolution/quality/destination, inspect the snapshot revision and keep the tab open. Later edits require a new export.                                                         |
| Failure/retry      | Persistent stage-specific error, safe project state, fresh retry. Quota/permission/worker failures cannot resume a partial encoder. Chosen partial files must be discarded.                                     |
| Interrupted/reopen | Recovery restores edits, marks the interrupted job, removes known local scratch output when locks are free, and asks for source relink. No background continuation is promised.                                 |

## Text and timing rules

Paste the chord sheet exactly as written. Plain subtitles keep two chord/lyric pairs together in up to four rows, without extracting separate chord events. Intro/music/outro continuations and metadata stay in their own bounded blocks. Repeated blocks keep distinct IDs. Reapplying text retains matching timings; changed blocks require review. Use the source waveform, drag/resize handles, numeric times or tap-to-time. Auto-sync is deferred; previously aligned projects retain their timestamps and display Saved.

All lyric/chord timestamps refer to source seconds. The ordered clip list maps output seconds into source ranges. Cuts hide omitted cues, repeats show the same source cues again, and a cut inside a line retains its active source chord. Audio fades refer to output seconds. Shared geometry, fonts, cue selection and layout drive preview and export.

Crowded chord rows stack at the same word anchor. Long text shrinks/wraps within bounds and produces a visible warning when it cannot all fit; saved content is not discarded. Split long cues before final export. Noto Sans Latin covers the English/Indonesian baseline; other scripts may need additional font coverage and review.

The in-app Help dialog documents controls, keyboard shortcuts, privacy, caches, support limits and local recovery. [Project format](project-format.md), [support](support.md), [privacy](privacy.md) and [release guide](release.md) provide the technical contracts.
