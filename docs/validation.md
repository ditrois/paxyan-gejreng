# Validation and remaining work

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
