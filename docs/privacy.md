# Client privacy and release review

The application is a static client. It has no application account, backend, database (including IndexedDB), media/text/project upload, remote inference, analytics or automatic diagnostic upload. The current beta is public; hosting does not process or store editor media. Browser/application vendors can operate their own services independently of this app.

## Reviewed data paths

- Source File → local worker demux/decode, thumbnails/waveform → native video/Canvas. Source identity hashes incrementally; original media is not copied to hosted storage.
- Supplied text → bounded parser/estimated cues → manual timing and shared Canvas layout. React/Canvas render strings as text; there is no lyric HTML evaluation.
- Timing → waveform/drag/numeric/tap controls. Auto-sync is deferred; the app has no model download or inference worker. Previously aligned project timestamps remain readable.
- Project → validated in-memory data, optional OPFS JSON/recovery/library files and user-requested downloads. Source files/permissions are reselected after reload. Web Locks and compare-and-swap prevent silent cross-tab writes.
- Export → immutable snapshot in a local worker → progressively finalized user file or OPFS/browser download. There is no server render/transcode or whole-video frame buffer.
- Diagnostics → at most 100 RAM stage events, explicitly downloaded. Only random job IDs, revision, kind/stage/status, elapsed time and capability flags are included; names, project IDs, lyrics, paths, media and raw errors are omitted.

## Safety and resource checks

Imported JSON is size/version/schema/bounds checked and cannot choose filesystem paths. Library filenames derive from hashed project IDs; output filenames/sidecars have strict app-owned formats. Unknown keys are stripped by validation. Colors are fixed-form hex values; user text is not inserted as markup. Wrong source identity needs an explicit decision. Previous complete recovery survives an aborted write, and manual JSON remains available without OPFS.

One heavy job per tab/cross-tab lock, bounded decoder pools, awaited encoder writes, closed samples, terminated workers, transient object URLs and optional cache deletion limit resource lifetime. Export checks codec availability and estimated local disk budget. Cancel/failure/reload preserves project data and removes known app-owned partials when locks permit. A chosen destination can retain an incomplete file after forced termination; discard it before retry. Storage eviction/private browsing/closing the tab can still lose browser-local recovery: JSON backups are essential.

The static host currently ignores `_headers`. Therefore the production HTML also enforces the main document CSP and no-referrer through metadata, tested without HTTP security headers. `public/_headers` retains the full portable policy (including HTTP-only nosniff, frame-ancestors and permissions values), and production preview applies those headers. HTTP-only values are not claimed on the native host; a header-configurable host is required to enforce them. Worker modules use trusted same-origin code. Connections are restricted to the same origin; model hosts and WebAssembly evaluation permissions are removed. Blob worker permission supports local worker execution; inline style permission supports React geometry controls. No camera/microphone/geolocation APIs are requested.

## License decisions

Mediabunny is unmodified MPL-2.0; its exact source link and license ship with the build. Noto Sans Latin 600/700/900 and Noto Sans Mono 600 are unmodified SIL OFL-1.1. React, Zustand, Zod, Radix, Noble and other bundled libraries retain their notices. `dist/licenses/BUNDLED.md` is generated from the build, and explicit dependency/font notices live under `public/licenses/`. Transformers, ONNX and their model-only notices are no longer distributed. No extra codec extension is included. FFmpeg/ffprobe and Playwright are development verification tools only.

## Evidence and release limits

Browser tests disable IndexedDB and observe requests during import, text edits, project round trips, failure/recovery and offline export. Malicious-looking lyric markup stays text. Earlier aligned projects retain exact timing on reopen and can be corrected/exported offline. Real two-build service-worker checks preserve drafts/recovery and remove only obsolete model/runtime caches on normal activation. OPFS projects, finalized outputs and the current/previous shell caches are preserved. See [validation](validation.md) and [support](support.md).

Auto-sync and automatic singing accuracy are deferred. Physical supported-device checks, manual accessibility and three real manual-workflow creator pilots remain release gates. Cloud/synthetic checks do not establish broad hardware support.
