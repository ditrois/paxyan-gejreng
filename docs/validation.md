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
- Final local result: production build, **10 core tests**, and **5 browser tests** passed. The fifth browser case verifies the worker can finalize into a structured-cloned file handle, in addition to the OPFS/download path.

## Follow-up gates before beta

- #3: representative annotated sung English/Indonesian recordings; line/chord accuracy, repeats/silence, model load/runtime/memory, and measured WebGPU/WASM support. A successful spoken example is not sufficient singing evidence.
- #4 and #17: MP4/H.264/AAC, other browsers/devices, rotated/VFR/longer sources, frame/audio drift and quantitative layout parity. Only codec paths actually supported on the device are offered.
- #10, #13, #14 and #16: draggable/zoomable timing, richer clip manipulation, crop reposition, history grouping, and the rest of the editor acceptance criteria. This preview provides numeric timing/trim and button-based split/reorder.
- #6 and #12: broader local project management and recovery/error UX; private browsing, disk exhaustion, migration/eviction and concurrency coverage.
- #19 and #20: longer stress tests, resource measurements, forced worker/device-loss and quota recovery. The ten-minute/500 MB guards have not been established as a safe operating envelope on all hardware.
- #21–#23: accessibility review, three representative guitar-creator projects, license/privacy review, selected host/asset strategy, deployment and rollback checks.

No accounts, database, remote inference, server worker, or media upload should be introduced to work around these open gates.
