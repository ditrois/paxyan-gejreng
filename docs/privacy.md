# Client privacy and release review

The application is a static client. It has no application account, backend, database (including IndexedDB), media/text/project upload, remote inference, analytics or automatic diagnostic upload. Hosting a private beta may add the platform's access gate; it does not process or store editor media. Browser/application vendors can operate their own services independently of this app.

## Reviewed data paths

- Source File → local worker demux/decode, thumbnails/waveform → native video/Canvas. Source identity hashes incrementally; original media is not copied to hosted storage.
- Supplied text → bounded parser/cues → local ASR word matching and shared Canvas layout. React/Canvas render strings as text; there is no lyric HTML evaluation.
- Model/runtime → explicit public static GET downloads after Auto-sync. The model revision is pinned; runtime WASM/module bytes have SHA-256 checks against the installed lockfile-pinned package. Cached models use HTTPS/pinned revision identity; model assets are not independently signature-verified. Clear timing downloads and retry if corrupted; manual timing stays available.
- Project → validated in-memory data, optional OPFS JSON/recovery/library files and user-requested downloads. Source files/permissions are reselected after reload. Web Locks and compare-and-swap prevent silent cross-tab writes.
- Export → immutable snapshot in a local worker → progressively finalized user file or OPFS/browser download. There is no server render/transcode or whole-video frame buffer.
- Diagnostics → at most 100 RAM stage events, explicitly downloaded. Only random job IDs, revision, kind/stage/status, elapsed time and capability flags are included; names, project IDs, lyrics, paths, media and raw errors are omitted.

## Safety and resource checks

Imported JSON is size/version/schema/bounds checked and cannot choose filesystem paths. Library filenames derive from hashed project IDs; output filenames/sidecars have strict app-owned formats. Unknown keys are stripped by validation. Colors are fixed-form hex values; user text is not inserted as markup. Wrong source identity needs an explicit decision. Previous complete recovery survives an aborted write, and manual JSON remains available without OPFS.

One heavy job per tab/cross-tab lock, bounded decoder pools, awaited encoder writes, closed samples, terminated workers, transient object URLs and optional cache deletion limit resource lifetime. Export checks codec availability and estimated local disk budget. Cancel/failure/reload preserves project data and removes known app-owned partials when locks permit. A chosen destination can retain an incomplete file after forced termination; discard it before retry. Storage eviction/private browsing/closing the tab can still lose browser-local recovery: JSON backups are essential.

The static host currently ignores `_headers`. Therefore the production HTML also enforces the main document CSP and no-referrer through metadata, tested without HTTP security headers. `public/_headers` retains the full portable policy (including HTTP-only nosniff, frame-ancestors and permissions values), and production preview applies those headers. HTTP-only values are not claimed on the native host; a header-configurable host is required to enforce them. Worker modules use trusted same-origin code, explicit pinned download URLs and verified runtime bytes; a document meta policy is not claimed to replace a worker-response CSP. `blob:` script/worker permission is needed for ONNX's locally generated module; `wasm-unsafe-eval` permits WebAssembly compilation. No JavaScript `unsafe-eval` is enabled. Inline style permission supports React geometry controls. No camera/microphone/geolocation APIs are requested. Single-thread WASM does not require COOP/COEP.

## License decisions

Mediabunny is unmodified MPL-2.0; its exact version's source link and license ship with the build. Transformers.js and the pinned Xenova model declare Apache-2.0. ONNX Runtime Web declares MIT; its license/third-party notices are included. Noto Sans Latin 600/700 is unmodified SIL OFL-1.1. React, Zustand, Zod, Radix, Noble and other bundled libraries retain their notices. `dist/licenses/BUNDLED.md` is generated from the build and explicit worker/runtime/font notices live under `public/licenses/`. No extra codec extension is distributed. FFmpeg/ffprobe and Playwright are verification tools only.

## Evidence and release limits

Browser tests disable IndexedDB and observe requests during import, text edits, project round trips, failure/recovery and offline export. Malicious-looking lyric markup stays text. Runtime corruption fails before any model download. The real pinned-model smoke runs cold online and after offline reload, checks that supplied lyrics persist, and rejects non-GET/offline external requests. It is a spoken functional check, not singing accuracy. See [validation](validation.md) and [support](support.md).

A private beta is appropriate for further evaluation. Representative English/Indonesian singing references, physical supported-device checks and three creator pilots remain release gates. Do not claim broad accuracy/hardware support from cloud/synthetic tests.
