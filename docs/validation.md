# Validation and remaining work

**Current scope — 2026-10-31:** Auto-sync is temporarily removed at the user's request. Manual waveform/drag/numeric/tap timing, shared neighbor boundaries and existing saved timestamps remain. Model/runtime downloads, the inference worker and related dependencies/assets are removed. #3/#9 automatic-singing acceptance is deferred, not claimed as passed. Physical-device/accessibility and real manual-workflow creator pilots remain required. Earlier inference results and counts below are historical release evidence; current checks and publication are recorded on #53/#23.

This PR is a working preview linked to roadmap #1. It does not close all phase 0 or beta gates.

## Local checks

- Node 24; Chromium 154.0.8037.57, Debian Linux.
- TypeScript/production build and core parser, alignment, project validation, fingerprint, timing-map and audio-envelope tests.
- Browser tests import a generated six-second VP9/Opus clip, correct cue timing, trim/split, undo/redo, save/reopen/relink project JSON, and export a 720 × 720 WebM while offline.
- Independent `ffprobe` checks verify VP9 video, retained Opus audio, dimensions, and the expected edited duration (5.5 seconds, with codec priming tolerance).
- Browser tests disable the application's IndexedDB entry point, record unexpected external requests, exercise offline shell reload/recovery, malformed JSON, cancellation/retry/mute, and concurrent-tab conflicts.
- Responsive layout was inspected at 1440 px and 390 px; no horizontal overflow was observed at 390 px. Desktop remains the processing target.
- A manual browser smoke check ran the pinned Xenova multilingual Whisper tiny q8 model against ten seconds of the public JFK speech sample. The worker matched both supplied lines in approximately 12 seconds including downloads on this cloud machine, with zero POST requests observed. This is a functional spoken-audio check, not a singing-accuracy or general-device performance result. The initial `onnx-community/whisper-tiny` export lacked cross-attention outputs for word timestamps and was replaced with the pinned Xenova export before submission.
- Warm-model matching was also exercised with the network offline: both lines reached Auto status. The loader constructs the model/tokenizer/processor explicitly and pins the model URL template because Transformers.js 4.3's convenience metadata discovery can otherwise request unpinned `main` files and break offline startup. This does not establish offline availability before the first successful asset/model download.
- Initial preview result: production build, **10 core tests**, and **5 browser tests** passed. The fifth browser case verifies the worker can finalize into a structured-cloned file handle, in addition to the OPFS/download path.

## Follow-up gates before beta

- #3: representative annotated sung English/Indonesian recordings; line/chord accuracy, repeats/silence, model load/runtime/memory, and measured WebGPU/WASM support. A successful spoken example is not sufficient singing evidence.
- #4 and #17: MP4/H.264/AAC, other browsers/devices, rotated/longer sources, broader VFR cases and frame/audio drift. The clip-timeline follow-up adds one generated VFR export/parity regression; it does not establish the full codec/device matrix. Only codec paths actually supported on the device are offered.
- Remaining #16 work: additional shortcuts and the rest of the editor acceptance criteria. Source cue/chord timing, clip editing and normalized crop/zoom controls now have interactive controls and grouped history.
- #6 and #12: broader local project management and recovery/error UX; private browsing, disk exhaustion, migration/eviction and concurrency coverage.
- #19 and #20: longer stress tests, resource measurements, forced worker/device-loss and quota recovery. The ten-minute/500 MB guards have not been established as a safe operating envelope on all hardware.
- #21–#23: accessibility review, three representative guitar-creator projects, license/privacy review, selected host/asset strategy, deployment and rollback checks.

No accounts, database, remote inference, server worker, or media upload should be introduced to work around these open gates.

## Interactive timing follow-up

Validated in the cloud using the workflow's Playwright Chrome for Testing 156.0.8078.4, Node 24, and the existing system FFmpeg:

- Production build, **21 core tests**, and **10 browser tests** passed.
- Core coverage includes source-bounded whole-cue motion, independent chord timing, edge resize limits, one uniform global offset, Unicode and chord-only split/merge, overlap detection, source-to-edit mapping, malformed chord timestamps, and grouped/canceled history.
- Actual mouse drags resize/move cues and move chords; keyboard fine adjustments preserve cue boundaries. A full drag is one undo step, and Escape restores its baseline without leaving partial history.
- Tap-to-time was tested while the original video plays. Split/merge and the global offset controls were exercised, then timing was saved/reopened/relinked with repeated edited ranges. Trimmed-out source material remains accessible for timing.
- Focused typing still autosaves and can be undone/redone as one field edit. The existing concurrent-tab conflict tests also pass.
- A delayed OPFS-write regression test reproduced and fixed an older save completion marking a newer edit as saved. The saved badge and unload guard now track the persisted project revision, independently of transient UI messages.
- A browser test exports a pointer-retimed lyric/chord overlay while offline, decodes the resulting video independently with FFmpeg, and checks its foreground glyph mask against the visible Canvas preview (intersection-over-union above 0.8).
- The remaining singing-accuracy, broader codec/device, long-input, accessibility and beta gates above are still open. This follow-up does not claim those benchmarks are complete.

## Draggable clip timeline

The clip-timeline follow-up uses the same Node 24/Playwright Chrome for Testing 156.0.8078.4 cloud setup and system FFmpeg. No dependency or runtime-model change is required.

- A clean dependency install, production build, **27 core tests** and **13 browser tests** passed (52.6 seconds for the complete browser suite). Browser tests use the workflow's bundled browser without a system executable override.
- New core cases cover stable-identity reorder, bounded and snapped trims, fractional source split/cut boundaries, invalid/empty ranges, cue-spanning cuts, repeated chord-event projection, and exact frame-duration accounting for fractional/VFR timestamps. A reproduced floating-point cut regression now selects the next segment at the boundary.
- Actual mouse drags reorder and trim ranges, including zoomed/scrolled trims. Undo restores a whole drag in one step; Escape and Ctrl/Cmd+Z restore the baseline. Numeric values committed immediately before dragging are retained. Keyboard trim/reorder and input-focus guards are exercised.
- During a held pointer trim, the browser checks that OPFS recovery still contains the preceding committed ranges and the saved indicator says editing. A split shortcut cannot mutate the list during that gesture. Save/reload/relink restores the committed clip list and unchanged source cues/fingerprint.
- Ripple deletion updates duration/source seeking, clears the edited Canvas and disables playback after the final clip, and supports undo/redo/full-source restoration. Existing text-only undo/recovery remains available before source media is linked.
- The clip workspace was visually inspected at 1440 px and 390 px. At 390 px the page has no horizontal overflow, and its waveform Canvas stays at the 302 px viewport width even when zoomed. Desktop remains the supported processing target.
- The generated VP9/Opus VFR fixture changes frame cadence (12/24/15 fps), colors and audio frequencies. The test verifies the actual timestamp deltas, trims and reorders via pointer gestures, repeats a range, and checks native seeking at exact cuts and playback across a repeated range.
- A real offline 5.5-second edited export is independently decoded by FFmpeg. Six sampled positions verify source colors and 220/440/880 Hz audio within 15 Hz. Active lyric/chord foreground masks agree with the native Canvas preview (IoU > 0.7), and positions beyond the lyric end have no stale foreground. Source-time cues and metadata remain byte-for-byte equivalent as JSON values. IndexedDB is disabled and unexpected network requests are rejected by the test.
- The generated fixture and its FFmpeg provenance are versioned in `tests/fixtures/`; no creator recording or copyrighted song is included. Wider singing/device/resource/accessibility/beta gates remain open. Native playback scheduling is not a frame-accurate export benchmark.

## Crop positioning

Normalized x/y position and 1–3× zoom share one display-space rectangle between native CSS preview and the worker renderer. Project version one gains a defaulted `framing` object, so existing files keep their centered view. Keyboard/sliders group undo by focus, and framing persists after save/reopen/relink without changing source-time cues.

Core geometry/default-validation tests and actual browser exports exercise a landscape source at 720 × 720 and a genuine 90° display-matrix H.264 source at 1080 × 1920. Independent decoded sample colors are compared with native video geometry (mean channel error below 20/255). The rotated source is detected as 360 × 640; silent input remains silent. Broad device/long-input performance remains a separate gate.

## Lyric import and bounded layout

Production build, **34 core tests** and **17 browser tests** passed after adding reviewed import, metadata, stable line/chord anchors and bundled fonts. Core tests cover extended/slash chords, CRLF/Unicode, unknown/malformed directives, chord-only rows, repeated lines, word-anchor movement, stacked chord lanes and bounded overflow without modifying the saved text. Browser tests verify conversion review before commit, retained manual IDs/times after an inserted line, metadata controls, visible long-cue warnings and real worker export with cached fonts while offline. Existing independently decoded glyph/geometry/audio checks pass with the new renderer.

## Local library, recovery and worker hardening

The hardening follow-up adds OPFS project/output files, persistent content revisions, a separate monotonic session revision, typed/runtime-validated worker contracts, tab/job IDs, a bounded diagnostics ring, heartbeat/stall detection, immutable snapshot guards, and synchronous/cross-tab concurrency protection. Recovering a file preserves its serialized content revision while advancing the session epoch, so another tab can detect real content conflicts.

The complete production build, **37 core tests** and **26 browser tests** pass on Node 24 / Chrome for Testing 156.0.8078.4, Linux. New browser cases exercise project-library reopen/removal, retained outputs, interrupted-job/partial cleanup, absent OPFS and decoder APIs, wrong media, silence/manual fallback, stale/malformed worker results, forced worker loss, duplicate destination selection, quota/permission denial, cancel/retry and a simulated stall. Persistent failure messages remain visible until dismissed or retried.

A generated H.264/AAC 44.1 kHz source exports to VP9/Opus 48 kHz. Independently decoded PCM verifies gain and both output fades within 0.035 of the expected gain; duration is checked independently. A native H.264 export also produces a real, independently decodable MP4 without audio for the silent rotated source; top-level box inspection confirms `mdat` precedes final `moov`, exercising the progressive trailing-metadata path. AAC encoding is still device-dependent, so MP4 with source audio remains disabled where AAC is absent. Existing color, Unicode glyph-mask, VFR/cut/repeat, silent rotated-source and offline/no-IndexedDB checks still pass. The longer generated resource benchmark is reproducible with `node scripts/benchmark-export.mjs 60` (or 599); see the release evidence added with its results. These tests do not establish singing accuracy, physical device-loss behavior, or a cross-device resource envelope.

### Generated medium/long resource check

`npm run benchmark:export -- 60` and `-- 599` generate moving 640 × 360 H.264 / AAC 44.1 kHz sources, reorder thirds, apply 0.6 gain/two-second fades, and export offline at 1280 × 720 VP9/Opus 48 kHz. Source/output files stay in a temporary local directory; no IndexedDB or external requests are allowed. FFprobe independently verifies streams, duration and packet endpoints.

| Input          | Import  | Export   | Peak browser process-tree RSS | Output   | A/V endpoint difference |
| -------------- | ------- | -------- | ----------------------------- | -------- | ----------------------- |
| 60 s, 8.7 MB   | 1.84 s  | 18.42 s  | 1,347 MiB                     | 14.3 MB  | 20 ms                   |
| 599 s, 87.2 MB | 11.25 s | 164.11 s | 1,452 MiB                     | 147.3 MB | 20 ms                   |

Reports: [60 seconds](evidence/generated-export-60s.json), [599 seconds](evidence/generated-export-599s.json). RSS sums all descendants identified by PPid, sampled every 250 ms, and can double-count shared pages. It is not JS heap size or GPU memory. The longer result stays below the 2 GiB observed export test budget on this cloud Linux/Chromium configuration; it does not validate a 4K/500 MB source or a weaker device. Keep the 10-minute/500 MB/4K rejection guards, recommend short 720p projects on a desktop with at least 8 GB system RAM, and use smaller takes/manual timing on constrained devices. These limits are protective caps, not a universal support promise.

## Static release, offline runtime and accessibility

The release follow-up adds a complete build-versioned shell precache, immutable active-shell responses, a waiting update policy, a two-shell rollback cache, security headers, same-origin split runtime/module assets with SHA-256 verification, bounded cache deletion, in-app Help, stricter unused-code checks, format lint and a clean-install local CI runner. No new application service/database is introduced.

A cold and warm/offline **real pinned-model** check matched both supplied spoken lines after reloading/relinking. The [report](evidence/local-inference-spoken.json) records exact timings/RSS, model/runtime versions and request counts. The model cache contains 43,622,127 bytes across seven files; verified runtime/module bytes add approximately 26.9 MB. All runtime downloads are same-origin; external requests are only static Hugging Face model assets. The offline round makes zero external requests, both rounds make zero non-GET requests, and IndexedDB is disabled. This establishes the actual local inference/asset path, not singing accuracy or physical WebGPU support.

Security headers are also applied to production preview. The real smoke caught an ONNX Blob-module CSP requirement; `blob:` script/worker and WebAssembly compilation are explicitly allowed without JavaScript `unsafe-eval`. Malformed runtime bytes are rejected and purged before model download. Malicious-looking lyric markup stays text. Full cold/warm downloads remain separate from ordinary offline shell editing/export.

Automated WCAG 2/2.1 A/AA checks cover empty/populated editor panels, Help/export dialogs, native-dialog focus restoration and 390 px overflow. They reproduced low-contrast labels and a StrictMode dialog-focus defect, which were fixed. Manual screen-reader and physical-device/creator checks remain separate beta gates.

Final release verification: a clean `npm ci` followed by format lint, strict TypeScript/production build, **37 core tests and 32 browser tests** passed. The post-build real-model smoke also passed under the final CSP and same-origin runtime configuration; its report includes the exact build/runtime digests. Native AAC encoding is unavailable in this tested cloud configuration, while Opus is supported; MP4 with audio is disabled rather than losing audio. Native H.264 silent MP4 is separately exercised. WebGPU API availability is recorded, but only WASM inference was tested.

Final recovery review reproduced a corrupt-current/failed-next-write edge case: an invalid current file must not overwrite the last valid previous manifest. The new browser regression forces that sequence and verifies the next reload still restores the good project. Another held-worker test verifies changed raw lyrics discard old alignment, while unrelated original-audio adjustments still allow valid source timing. The full 32-case browser suite and all 37 core tests pass after these changes.

## Publication provenance and update/rollback rehearsal

The initial owner-private static deployment succeeded and is recorded in `public/release.json`. An unauthenticated Chromium probe reaches HTTP 401 “Sign in required”. The owner authorization provided by Sites subsequently verified the online editing/export workflow; a cookie-authenticated hosted offline run remains pending, as detailed below.

The shell lifecycle regression uses the actual production build plugins to produce two static artifacts. It verifies a waiting worker cannot replace an active page’s unapplied lyric draft, explicitly saves before closing all tabs, reopens the same project offline under the new shell, and rolls back to the earlier shell. A newly added static release record distinguishes the active caches; IndexedDB is disabled, no service-worker code is mocked, and both shell caches/project manifests survive. Native saved-version rollback is tracked on #23.

The update follow-up also reproduced a lost interruption notice when another tab temporarily holds the processing lock. Startup recovery is memoized, unfinished jobs are reported before cleanup is available, and acknowledged interruptions stay idempotent across reloads. Per-job locks and monotonic record writes prevent a late old update overwriting recovery status. The browser regression seeds a running job/partial file to reproduce the durable state after a crash, holds another tab’s heavy lock, confirms that partial survives while locked, releases it, verifies cleanup/acknowledgment, then reloads again without a repeated interruption notice and performs a fresh export. Jinja/tokenizer worker dependency notices are included explicitly.

An owner-authorized hosted browser run now passes local video import, cue-time edits, square framing, trim/repeat/undo/redo, JSON backup/reopen/relink, OPFS recovery and real online VP9/Opus export (720×720, 10.02 s). IndexedDB is disabled, there are zero non-GET requests and no external requests. [Hosted report](evidence/hosted-workflow.json). The provided owner authorization remains scoped to the Site and is not packaged or logged. It is not attached to the browser-internal initial service-worker request: `/sw.js` receives401. Thus hosted offline behavior under an actual owner-cookie session remains unverified; local offline editing/inference/export and two-build update/rollback checks are separate evidence.

Final follow-up verification: clean dependency install, lint/strict build, **37 core and 33 browser tests passed**. The held-worker fixture now uses an idle worker while messages are intentionally withheld; the lock/reload recovery regression also passed three consecutive runs. Project-name input is explicitly disabled until recovery resolves, with a delayed-start regression preserving one typing undo group. Real pinned-model matching still succeeds for both supplied spoken lines online and offline after reload (11.3 s cold / 6.2 s warm, zero non-GET/offline external requests).

## Static-host policy verification

The live host does not apply `_headers`: an authenticated probe found no CSP, nosniff or no-referrer HTTP headers. The build now also adds main-document CSP and no-referrer metadata. The actual two-build browser test deliberately serves without HTTP security headers, verifies inline-script execution is blocked and fetches omit the referrer, then exercises waiting update/project recovery/rollback. HTTP-only policy values and a worker-response CSP remain host capabilities, not claims about HTML metadata. All media/inference processing remains client-only; no application server was added.

The policy follow-up passes a clean install, lint/strict build, **37 core and 33 browser checks**. The headerless-policy/update and durable interrupted-job recovery regressions also pass three consecutive repetitions each. The recovery fixture now seeds the durable running-job/partial-file state after a crash, so it checks recovery independently of a live mock worker's lifetime.

## Independent timing references and correction effort

The [annotated timing benchmark](timing-benchmark.md) adds an optional independent reference to the actual cold/offline browser inference runner and a separate local JSON scorer. It requires complete source-ordered cue coverage and the exact source fingerprint, counts unmatched boundaries against the ±500 ms candidate, records false alignment on non-alignable material, and separates automatic timing from human corrections. Corrected files must retain cue/chord identities and lyrics; correction duration is explicitly human-reported. Metrics omit cue text, local source paths and project IDs. This tooling adds no application runtime or service.

Verification on 2026-10-29: clean local dependency install, lint/strict build, **45 core and 33 browser tests passed**. Eight new scoring/CLI cases cover unmatched denominators, repeated occurrences, inclusive tolerance, empty denominators/false alignment, source/text/subset/manual-draft rejection, even-sample median/nearest-rank p90, correction identity/effort, and sanitized local JSON errors. All 41 production files match the archive already deployed as private version 3, byte-for-byte, so no new Site deployment is required for this tooling/documentation change.

The extended runner also preserves its real pinned-model functional path: the two public spoken lines match cold (10.808 s) and after offline reload/relink (5.680 s), with zero non-GET requests and zero offline external requests. The updated [spoken report](evidence/local-inference-spoken.json) records the actual build/runtime hashes and capabilities. Genuine independently annotated singing references have not been supplied; the user confirmed that recordings are not yet available. The annotated singing acceptance and physical/creator/owner-cookie hosted-offline gates stay open; synthetic scoring tests and spoken matching do not close them.

## Original chord-sheet presentation

The import review now displays its original source snapshot directly in a monospaced, horizontally scrollable block. It preserves spaces, tabs, blank lines, chord-only rows, section/repeat wording and line breaks rather than reconstructing inline bracketed chords. The text editor disables soft wrapping; source extraction remains separate from rendering/timing. Applying commits the exact reviewed snapshot to `project.lyrics`. Help, examples and import instructions support chord-above-lyric sheets without requiring conversion to ChordPro.

Verification on 2026-10-29: clean local CI passed install, lint, strict build, **46 core and 34 browser tests**. The new core case preserves raw CRLF/whitespace alongside extracted cue data. The browser regression compares exact text through review/back/apply, JSON download, recovery and project reopening, including long rows, blank lines, tabs, mobile horizontal scrolling and a WCAG 2/2.1 A/AA scan of the review dialog. Existing cue-anchor, preview/export, privacy, update and recovery checks pass.

The user's complete 72-row example was additionally checked locally: review/applied text/JSON/offline recovery/reopened review match exactly; desktop and 390 px visual checks preserve the chord-above-line presentation with no page overflow. IndexedDB was disabled and there were zero external/non-GET requests. The supplied song text and resulting project/screenshots stay outside Git and deployment archives. This verifies formatting, not singing synchronization without the original recording.

## Redirected cached-page navigation

Public-host verification found that `/index.html` is redirected to `/`. The cached HTML therefore has `redirected: true`; returning it directly for navigation produces Chromium `net::ERR_FAILED`, including offline reloads. The headerless two-build test server now reproduces that canonical redirect: it failed with `ERR_FAILED` before the fix. The service worker reconstructs redirected cached navigation responses with the same body, status and headers, preserving the page and its policy while removing the redirect flag. Its source template also participates in the shell version hash.

The focused real update/rollback test passes with online reload, waiting-update draft preservation, offline reopening, project recovery and rollback under the canonical redirect. Full release counts and public-host verification are recorded on issue #23. This changes only cached-page delivery; user text/media remain on-device and the original chord-sheet presentation is retained.

The final clean install/lint/strict build, **46 core and all 34 browser tests passed** after this navigation repair. The waiting-update policy, original-format import and saved project contracts remain covered.

## Four-row plain text subtitles

New projects default to literal text subtitles: two chord/lyric pairs occupy one four-row block, without independent chord events. Blank rows delimit blocks; section headings and an incomplete final block remain shorter. The multiline editor, fixed-column preview and export retain row text/indentation; the original complete sheet remains in project JSON. A bundled Noto Sans Mono face is cached for document/worker use. Old projects retain their chord-event format; changing format requires Apply and is undoable. Plain-block splits occur between pairs and merges cannot exceed four rows.

Clean install/lint/strict build, **51 core and 35 browser tests passed**. The new cases cover grouping/raw source, NBSP/tabs, fixed-column geometry, unchanged text through alignment, split/merge bounds and schema compatibility. A real browser test checks default mode, unapplied text during format switching, multiline undo, JSON/recovery, no chord lane/fields, automated WCAG, and an offline WebCodecs export. Its decoded FFmpeg glyph mask agrees with the preview (IoU > 0.75), with four separate text-row bands. Existing chord-event tests explicitly select their compatible format and continue to pass.

The [real model text-block report](evidence/local-inference-text-block.json) verifies one four-row block containing two public spoken-reference lyric lines and two synthetic chord rows. The pinned WASM path preserves the entire block with an empty chord-event array, online (11.989 s) and after offline reload/relink (6.673 s); zero non-GET/offline external requests. This is functional block-preservation evidence, not singing accuracy, physical GPU or creator acceptance.

## Remove the separated chord editor for saved projects

The editor now uses text blocks for every project, including JSON imports, local-library opens and OPFS recovery. The format selector, conversion dialog, independent chord fields/color/lane and “Lyrics & chord timing” view are removed. Apply updates literal subtitle blocks directly. The remaining timing view moves/resizes each complete subtitle as one interval.

Incoming legacy projects are migrated before display. Unchanged source sheets retain their exact text; direct cue wording edits are reflected rather than reverted. Matching old lyric timings supply grouped outer bounds, marked for review. A complete pre-migration JSON snapshot is embedded as `originalProject` and available through Download original project backup. Migration is idempotent. Over-limit content retains its complete backup and requires shorter blocks before export, rather than hanging recovery or truncating silently.

Clean local install/lint/strict build, **55 core and 36 browser tests passed**. New tests cover timing carry-over, edited wording, original-project round trip, idempotence, over-limit preservation and both legacy JSON import and OPFS recovery. Browser tests explicitly assert that the old selector/view/chord lane are absent after opening old data; they also verify the original download, single-block gestures, direct apply, accessibility and actual offline preview/export parity. Historical separate-chord UI tests were updated to exercise whole-subtitle operations; compatibility parser tests remain for archived-data reading. Public verification and exact deployment provenance are recorded on #23.

## Keep two complete pairs across blank separators

The public version 7 importer was reproduced creating four two-row subtitles from four chord/lyric pairs separated by blank lines; its first preview had only two text-row bands. Blank source rows now stay verbatim in the source sheet without flushing a subtitle early. Regular subtitles group four nonblank rows, including CRLF and nonbreaking-space separators; headings and a final unmatched pair can remain shorter. The input placeholder also shows both pairs.

Existing automatic text blocks are regrouped on open/recovery only when their complete row stream still equals the current source sheet. Repeated wording maps by row position to the correct outer timing bounds, marked for review; the original JSON is retained. Manual timing/splits and directly edited wording remain unchanged, and migration is idempotent. Apply lyrics explicitly rebuilds grouping from the source.

Core regressions cover separators, repeated rows, exact source/backup preservation, timing bounds and deliberate edits. Browser regressions cover an old single-pair OPFS project, portable JSON, split preservation, four visible preview row bands and a real offline export whose independently decoded FFmpeg glyph mask matches the preview (IoU above 0.75). No user recordings or lyrics are added to the repository; public-host verification and publication provenance are recorded on issue #23.

## Three-second tutorial intro

Core checks cover old defaults, the original midpoint selection below 40 seconds and 00:20 selection at/above 40 seconds, output offsets across reordered/repeated clips, silent-leading audio/fades, and complete long title/artist strings inside landscape and portrait bounds without ellipses. The browser fixtures use 24-second and 40-second sources with red starting footage, green at the expected midpoint/00:20 capture time, and a blue ending, plus generated audio. In the 24-second source, 00:20 is blue so an incorrect fixed capture is detectable. Intro preview must be green, stay paused/resume, transition at three seconds, and map reordered/repeated body clips to their original times. JSON/recovery/relink retain settings and source cues, without serializing the still image.

A real offline WebM export is decoded independently with FFmpeg: intro frames remain green through 2.9 seconds, body footage is red after three seconds, complete intro glyphs agree with preview (IoU above 0.75), the three-second edited body produces a six-second output, and decoded PCM is silent in the intro with retained body gain/fades. A separate short rotated-source case checks midpoint capture, portrait preview, and required title/artist fields. Local release results and public-host evidence are recorded on issues #39 and #23. These generated checks do not establish singing accuracy or physical-device compatibility.
