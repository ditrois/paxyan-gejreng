# Browser-only architecture

The agreed product/phase plan is saved in [roadmap #1](https://github.com/ditrois/youtube-chrod-gitar/issues/1) and its 22 task issues. This document records the current implementation choices.

| Concern              | Implementation                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| Application          | React, TypeScript, Vite; static SPA                                                             |
| UI                   | Tailwind CSS, shadcn-style Button with Radix Slot, Lucide icons                                 |
| State/validation     | Zustand in memory; Zod for versioned project files                                              |
| Player/editor        | Native video, custom React timeline, shared Canvas overlay renderer                             |
| Media I/O and codecs | Mediabunny, WebCodecs, OffscreenCanvas, browser worker                                          |
| Audio                | Web Audio preview gain; chunked sample processing for export                                    |
| Timing               | Transformers.js + ONNX Runtime Web, quantized Whisper tiny, local word/lyric sequence alignment |
| Persistence          | JSON project files, OPFS recovery/output files, Web Locks                                       |
| Asset cache          | Service Worker/Cache Storage; no IndexedDB                                                      |
| Checks               | Vitest, Playwright, independently decoded exports via FFmpeg/ffprobe                            |

## Source and output timelines

All cue/chord times refer to the original source video. The edit decision list is an ordered array of source ranges. `locate()` maps output time to a specific source segment, including repeated/reordered material. Preview, waveform, audio envelopes, and export consume that same mapping.

Cues are clipped implicitly by the selected source ranges during playback/export. Splitting or deleting a clip never rewrites source timings or media bytes. Jobs receive immutable project snapshots; alignment results carry the originating immutable job/project/revision envelope and are accepted only while source identity, supplied lyrics, cue contents and the raw text draft still match. Unrelated audio/style edits do not invalidate source timing. Import results require the exact session revision.

`clips.ts` supplies the segment boundaries used by `locate()`, the edited waveform/cue projection, and worker video/audio export. Cut comparisons tolerate floating-point subtraction at fractional source times. VFR inputs retain second-based source timestamps; interactive trim handles snap to the nominal 30 fps output grid, while numeric inputs and existing project files retain subframe timestamps.

`ClipTimeline` fixes its pixel/time scale during a pointer gesture. Reorder previews use a drop marker without shuffling the underlying list until release; trim previews update only the target source range. Both use the existing gesture history and defer autosave until commit. Escape/Ctrl/Cmd+Z, capture loss, window blur, focus changes or unmount cancel the gesture. Clip IDs keep selection stable across reorder/undo, and repeat creates a fresh ID without duplicating cues.

Export samples each segment at 30 fps from its exact start, shortens its last sample to end exactly at the cut, and starts the next segment at the accumulated output boundary. Integer frame counts avoid floating-point phantom frames. Preview at the final output endpoint holds the last included sample instead of displaying a cue from beyond the trimmed range; an empty edit clears the preview. Native playback remains a browser-scheduled preview rather than a frame-accurate export clock.

## Preview/export parity

`drawOverlay()` is shared by the visible Canvas and export worker, using identical fonts, cue selection, style values, wrapping and chord positions. `frameRect()` defines fit/fill, normalized horizontal/vertical positioning and zoom in oriented display space. CSS native-video geometry and worker `drawFrame()` use the same rectangle. CanvasSink decodes a bounded pool of source-sized, orientation-corrected canvases before the output transform. Output samples are generated at explicit timestamps; recording the screen in real time is not the export mechanism.

`layout.ts` accepts a text measurement function and returns bounded text/chord rows, stacked collision lanes and explicit overflow warnings. Layouts are cached per immutable project/cue/size. `fonts.ts` loads Noto Sans 600/700/900 from pinned `@fontsource/noto-sans` 5.2.10 into both document and worker FontFaceSets and Cache Storage, independent of service-worker activation. Export waits for these fonts. The OFL notice is shipped in `public/licenses/`.

Lyric import retains raw source, section labels, metadata and unknown/malformed content. The import review displays the exact source snapshot in a horizontally scrollable monospaced block, preserving whitespace and line breaks. Applying commits that snapshot to project lyrics; cue extraction remains separate and never serializes bracketed chords into the displayed sheet. A bounded monotonic line match retains unchanged cue/chord IDs and timing; Unicode prefix/suffix anchor mapping preserves unaffected chord anchors during direct edits and marks affected cues for review.

Video decode/render/encode and audio processing run concurrently within each source range. Samples are released and writes awaited for backpressure. MP4 uses trailing metadata (`fastStart: false`) to avoid buffering the entire output in memory. The browser never sends media to a rendering service.

## Local files and recovery

### Source timing workspace and history

The source-timing workspace uses original source seconds and a separate playback mode from the assembled clip preview. Switching back maps the displayed source point to the first matching edited range, or the beginning if that material was trimmed out. Cue operations never rewrite the edit decision list.

`timing.ts` implements shared-boundary movement/resizing, bounded global offsets, text-block split/merge, and source-to-edited seeking. `joinCueTimings` partitions original source seconds in existing cue order: first start 0, next start shared with previous end, final end at source duration. It preserves next-start anchors where feasible and clamps boundaries to retain positive durations (40 ms minimum, reduced to duration/count for dense short projects). Store edits normalize all entry paths, including alignment and reapplication. Replacement normalizes older gaps/overlaps and retains the pre-repair JSON in the existing original backup without nesting it. Raw text and clips are unchanged.

`retimeCue` edits a boundary and its neighbor atomically. Interior body moves retain duration and adjust both neighbors; outer body moves adjust their interior edge while keeping the source edge fixed. Global offsets shift all interior boundaries uniformly. Pointer movement is calculated from the complete cue array at gesture start and the initial pixel/time scale, so reversing or canceling restores every neighbor and its review state without drift. Numeric fields, keyboard increments, playhead placement and tap timing share the same operations. Preview and export use identical half-open intervals, so an exact shared boundary selects only the following subtitle; the paused final source endpoint retains the last subtitle.

History groups hold a pre-gesture snapshot. Pointer updates remain preview state until release creates one undo entry; Escape restores the snapshot and its redo stack. Field edits share the same history grouping, but may autosave during pauses while focused. This distinction preserves autosave behavior without persisting canceled pointer drags. Revisions still advance during live edits so stale analysis cannot overwrite work.

Autosave records the revision associated with each completed file write. An older queued completion cannot mark a newer project saved, and the unload guard compares actual revisions rather than trusting a possibly stale status label. Canceling or undoing an edit also advances the revision until the restored state is persisted.

Waveform generation retains up to 50 peaks per source second (30,000 maximum). Both timelines paint only their visible scroll window to a viewport-sized Canvas. Edited waveform sampling maps each output pixel into its source range. The clip ruler and projected cue instances are limited to the visible window; zoom never allocates a many-screen-wide image or per-peak SVG elements.

The JSON manifest contains validated editing data and source metadata/fingerprint, not media or serializable permissions. Relinking checks a streaming SHA-256 of the full source. A mismatch asks explicitly before resetting timing and retaining text/style.

OPFS recovery keeps current and previous complete manifests. Writes are serialized within a tab, protected by a Web Lock, and checked against the expected raw revision across tabs. A failed/stale save prompts a JSON backup rather than overwriting another tab. User originals and chosen exports are never included in cache deletion.

Export-cache cleanup and rendering coordinate through a shared/exclusive Web Lock. The cancel path aborts encoders/writes and removes incomplete OPFS files where possible. Job records survive reload; once cross-tab locks are free, recovery removes the interrupted tab’s known partial OPFS outputs. User-chosen partial files are explicitly reported for the user to discard. Explicit cache cleanup removes remaining app-owned scratch exports. Finalized OPFS files remain until cleanup so their File snapshots stay downloadable.

## Models and network

Only explicit Auto-sync starts the model/runtime download. The locked ONNX binary is split into <25 MiB same-origin assets, assembled into one bounded buffer, and verified with SHA-256. Its module is verified separately and loaded as a local Blob URL. Cache Storage retains these optional downloads independently of the app shell. Whisper tiny is pinned to `Xenova/whisper-tiny` revision `5332fcc35e32a33b86612b9a57a89be7906102b1`. WASM compatibility mode uses one thread and needs no COOP/COEP. Experimental WebGPU requires device support.

The loader creates the model, tokenizer, and processor with explicit options, and fixes the remote model URL template to that revision. This avoids unpinned metadata probes in Transformers.js 4.3's convenience pipeline discovery that can fail during offline startup.

Audio is decoded in chunks into a bounded mono 16 kHz inference buffer (maximum approximately 38.4 MB for the enforced ten-minute limit), not full-rate multichannel PCM or decoded video. Model loading itself adds a separate device-dependent memory requirement. The word matching algorithm is bounded to 2,500 supplied and 5,000 recognized words.

Downloads come from the pinned model's Hugging Face static endpoints, application assets produced by Vite, including same-origin verified ONNX runtime chunks/module. No remote inference, browser SpeechRecognition service, account service, application database, or analytics endpoint is used.

## Decisions still requiring phase 0 evidence

The browser-only requirement is fixed. Model selection/quantization, timing quality for singing, practical resource limits, the codec fallback matrix, and detailed chord-layout edge cases still need the planned representative benchmarks. Any fallback must stay local. Mediabunny's MPL-2.0 terms and the pinned model/runtime/font/optional-codec licenses must remain part of release review.

## Local library, processing lifecycle and diagnostics

`library.ts` stores up to 50 validated project JSON copies under hashed project IDs, plus finalized export sidecars with revision/dimensions/size. Library deletion never traverses a user-supplied path or deletes original files. Startup recovery completes before user input/import can alter the project. Global recovery uses compare-and-swap under a Web Lock; stale tabs cannot silently overwrite the library before failing that check.

Content revision is serialized in version-one JSON with a zero default. A separate session revision advances on recovery/open, edits, undo and cancel. Reopening the same content does not stamp a different serialized revision merely because it is read by another tab. Autosave tracks session revisions; output metadata records the exact worker snapshot revision.

Worker requests/results are discriminated Zod contracts. Each message carries random job/tab IDs, project ID, revision and a stage code. A synchronous main-thread latch holds across destination selection, and workers take a cross-tab heavy-job lock. Exports share a file lock; cleanup requires it exclusively. Heartbeats, a two-minute missing-heartbeat timeout and a five-minute no-progress timeout terminate stalled work and preserve editing data. A new job or explicit dismissal clears a persistent processing error.

Local diagnostics retain at most 100 stage events in RAM and download only on request. They contain random job IDs, kind/stage/status/revision/elapsed time and capability booleans; they omit project IDs/names, media, lyrics, local paths and raw error messages. Small OPFS job records support interrupted-work recovery, not background continuation. No diagnostic upload or database is used.

Plain subtitle mode groups four nonblank source rows (two chord/lyric pairs) into one cue without extracting chord entities. Blank separators stay in the unchanged source sheet and do not interrupt four-row grouping; section headings remain separate short text cues. Instrumental labels (Intro/Outro, Int./Interlude, Musik/Music, Melodi/Melody, Solo) collect their following literal chord-only continuation rows in bounded four-row chunks. Recognition handles dotted/dashed progressions, slash bass and parenthesized symbols without changing text or creating chord entities. A chord row followed by lyric text starts the next verse even without a blank separator; ordinary lyric sentences beginning with music/melodi are not section labels. The importer packs complete chord-plus-lyric runs as units, so a wrapped lyric cannot strand the next chord at a four-row boundary. Unlabelled chord runs, unchorded text, numbered/wrapped section labels, capo notes and original-key divider groups create separate boundaries. A unit longer than four rows continues in bounded chunks without repeating or discarding text. Classification never creates chord entities. Saved automatic one-pair text imports are regrouped when their rows still match the source, preserving grouped outer bounds and the complete original backup. Direct text edits and deliberate manual splits are retained. A bundled Noto Sans Mono 600 face and one shared left origin preserve fixed-column spacing in preview and worker export; long rows shrink as a whole instead of wrapping. Editing uses one multiline field and one interval; splits occur between the two pairs and merges cannot exceed four rows. Automatic matching may ignore note-only rows for timing, but never changes the stored block or creates chord events. All editor replacement paths migrate legacy data before display. A complete pre-migration JSON backup stays in the portable project; old data is never exposed as a second editor mode.

## Tutorial opening card

Optional `intro.enabled` prepends exactly three output seconds before the edited clips. The import worker captures the midpoint of the original source when it is under 40 seconds, otherwise 00:20, returning a bounded in-memory JPEG; relinking regenerates it. Portable JSON contains settings and artist text, not captured image bytes. Export decodes the same source timestamp locally. One Canvas renderer fits the complete title/artist and literal Tutorial Chord Gitar in landscape, square and portrait safe bounds without ellipses. The thumbnail composition uses a neutral directional gradient, a lime label, a 900-weight title (112 px at 1280×720 for normal titles), a 44 px artist credit and word-aware wrapping. A bounded fit search preserves complete long/unbroken names. Preview, worker export and the PNG action share this renderer and cached layout.

The thumbnail action snapshots the current project and in-memory source JPEG, renders a 1280×720 Canvas, and downloads a PNG with a sanitized bounded filename. It does not seek playback, alter the project/intro setting, upload pixels or add image bytes to portable JSON. It is available independently of video intro enablement and output aspect. The main/worker FontFaceSets and Cache Storage contain the same four bundled faces, including the new 900-weight title face.

The opening segment is fixed in the edited timeline and has no subtitle events. The preview uses a pauseable monotonic clock for the silent still, then resumes native video at the first edited source range. Source timing mode remains independent. Output video timestamps, projected timeline segments and body audio timestamps gain a three-second offset; source cue/clip anchors remain untouched. The worker explicitly encodes leading PCM silence when an audio track exists, then applies volume and fades relative to the body. Total duration, storage budgeting, library summaries and the ten-minute export cap include the intro. Old project defaults disable it; enablement and title/artist use existing undo, JSON and recovery paths.

### Corpus grouping audit

`node scripts/audit-grouping.mjs CORPUS.json REPORT.json` runs the real importer, source/row preservation checks, four-row/no-event checks, independent reference pair/wrapped-run and metadata boundaries, joined source timing and project reopen idempotence. A local corpus entry has artist/title/url, a `textFile` path and `rowsAnnotated` records (`row`, `kind`, `text`); reference kinds come from publisher chord markup plus reviewed notation/heading fallbacks. Reports contain metadata, hashes, row numbers and errors, never source lyrics or local file paths. Corpus HTML/text stays outside Git and deployed assets. This is a developer verification tool, not application-side scraping or a server processing feature.
