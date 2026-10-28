# Chordcut

A guitar lyric/chord video editor that runs on your device. Open an original or already edited video, add lyrics with chords, correct timing, make basic edits, and export a video with the overlay burned in.

**No backend, accounts, database (including IndexedDB), user-media uploads, remote inference, or automatic telemetry.** The website downloads application/model assets. Video, audio, lyrics, projects, analysis, and rendering stay in your browser.

This is the first working preview of the [MVP roadmap](https://github.com/ditrois/youtube-chrod-gitar/issues/1), not a completed beta. Singing accuracy, the broad device matrix, and the remaining phase exit gates are still open.

![Chordcut editor preview](docs/images/editor.png)

## Run locally

Use Node.js 24 and desktop Chrome/Edge with WebCodecs. Actual codec availability depends on the browser and device.

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run dev
```

The environment variable skips downloading the unused **Node** inference runtime. Browser inference uses ONNX Runtime Web. In PowerShell, set `$env:ONNXRUNTIME_NODE_INSTALL="skip"` before running `npm ci`.

```sh
npm run build
npm run preview
```

`dist/` is a static website served at the origin root. HTTPS or localhost is required for the browser APIs. No application API or credentials are needed.

## Use the editor

1. Open a local video. Import reads metadata and generates waveform peaks without uploading the file.
2. Paste ChordPro lyrics, such as `[Am]A little light across the [G]water`, and click **Apply lyrics**. Chords above lyric lines also have a reviewed conversion path.
3. New cues initially use **estimated spacing**. Auto-sync offers on-device Whisper timing; each cue remains marked for review until aligned or manually edited. Open a cue to change source-time boundaries, text, chord positions, or chord timestamps.
4. Style the bottom overlay. Use the Video panel for aspect ratio, fit/center crop, numeric trim, split, delete, reorder, volume/mute, and fades. Edits preserve the original source file. Undo/redo is available.
5. Save a `.guitarproject.json` backup. Reopen it and select the original video to relink. The full-file SHA-256 identity check detects a changed source; it never silently applies timings to another video.
6. Export using a locally supported format. MP4 requires H.264/AAC; WebM uses VP9/Opus. A format is disabled when the required encoders are missing. Audio is retained, including a silent track when muted.

Space plays/pauses; arrows seek by a second; Shift+arrows seek by a frame; Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo/redo. Shortcuts are guarded while typing.

## Local persistence and processing

- Zustand holds the active project in memory. Portable project JSON is the durable backup; media is not embedded in it.
- OPFS stores small recovery files and browser-generated exports. Web Locks and revision checks prevent silent concurrent-tab overwrites. Recovery can be unavailable or evicted, so keep your JSON backups.
- Source permissions/File objects do not survive a reload. Recovery restores edits and asks you to relink the video. Closing a tab interrupts analysis/export; it does not create a remote background job.
- Export writes progressively to a chosen filesystem destination when supported, otherwise to OPFS and then a browser download. **Clear export cache** removes app-owned cached exports after you have saved downloads; it preserves project recovery and original videos.
- A small service worker caches the shell/static assets. Warmed editing and export work offline. Local model assets need a successful first download before offline inference is possible.

## Automatic timing

The timing worker uses a pinned, quantized multilingual Whisper tiny model through Transformers.js/ONNX Runtime Web. Compatibility mode uses single-thread WASM; WebGPU is experimental and opt-in. The first model download is roughly 100 MB, plus the runtime. Cancel terminates the local worker. Manual timing is always available.

Timestamped model words are matched to the supplied lyrics using monotonic sequence alignment. The model never replaces the supplied text or guesses chords. Unmatched lines retain review status; manually timed lines are preserved. Singing, repeats, silence, and instrumental passages require the phase 0 benchmark and review.

## Verification

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

Browser tests also need `ffmpeg`/`ffprobe` for independent validation of the generated video/audio. To use an installed Chromium in Linux:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e
```

The tests exercise local editing, cue correction, undo/redo, JSON round-trip/relink, offline export and reload, malformed files, cancellation/retry, mute preservation, and concurrent-tab recovery. The synthetic video fixture is generated with FFmpeg test patterns and a sine tone; no song or user recording is included.

See [architecture](docs/architecture.md) and [validation/remaining work](docs/validation.md). CI runs build, core tests, and browser tests on PRs.

## Current preview limits

- One video source; initial guardrails are 10 minutes, 500 MB, mono/stereo audio, and up to 4K source pixels. These are protective upper bounds, not validated promises for every device. Start with short 720p projects.
- 720p/1080p output with contain or center crop. Free crop positioning, draggable/zoomable timeline tools, richer project management, and the remaining roadmap acceptance criteria are follow-up work.
- The supported codec path is checked at runtime. Tested WebM output is documented; broad H.264/AAC/HEVC/VFR/rotation/device coverage remains open.
- Local inference is a draft timing aid. Singing accuracy and the WebGPU/device performance matrix are not established by the synthetic-video export tests.
- Static hosting must serve the generated JS/WASM with correct MIME/CORS and adequate asset limits. The current ONNX WASM asset is about 26.9 MB; hosts with a 25 MiB per-file cap need a separate compatible asset-hosting strategy. No deployment is made by this PR.
