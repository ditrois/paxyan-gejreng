# Chordcut

A guitar lyric/chord video editor that runs on your device. Open an original or already edited video, add lyrics with chords, correct timing, make basic edits, and export a video with the overlay burned in.

**No backend, accounts, database (including IndexedDB), user-media uploads, remote inference, or automatic telemetry.** The website downloads static application/font assets. Video, audio, lyrics, projects and rendering stay in your browser.

This is a public preview of the [MVP roadmap](https://github.com/ditrois/youtube-chrod-gitar/issues/1). The [live editor](https://chordcut-ditrois-studio.jyotisa1616.chatgpt.site/) uses manual subtitle timing; Auto-sync is deferred at the user's request. Physical-device validation and creator-pilot acceptance remain open. Publication status is recorded on [#23](https://github.com/ditrois/youtube-chrod-gitar/issues/23).

![Chordcut editor preview](docs/images/editor.png)

## Run locally

Use Node.js 24 and desktop Chrome/Edge with WebCodecs. Actual codec availability depends on the browser and device.

```sh
npm ci
npm run dev
```

```sh
npm run build
npm run preview
```

`dist/` is a static website served at the origin root. HTTPS or localhost is required for the browser APIs. No application API or credentials are needed.

## Use the editor

1. Open a local video. Import reads metadata, generates three thumbnails and waveform peaks without uploading the file.
2. Paste your chord sheet as written and click **Apply lyrics**. Two chord/lyric pairs stay in one four-row text component with a single start/end interval, in editor, preview and export. There is no separate chord lane, chord editor, format selector or conversion dialog. Blank lines stay in the source sheet without ending a subtitle early; headings/final incomplete blocks remain shorter. Intro, Int./interlude, Musik/music/melody and outro sections keep their chord-only continuation rows together, in blocks of at most four rows, without borrowing rows from a following verse. Wrapped lyric runs stay with their chord when they fit within four rows; these blocks may be shorter than four rows. Unlabelled instrumentals, spoken labels, capo notes and original-key separators do not shift the following pairs. Old projects automatically open as text blocks, carry matching outer timings for review, and retain their complete original JSON as **Download original project backup**. Direct cue wording edits are retained during migration. The source sheet stays unchanged unless those saved cue edits need to be reflected.
3. New cues initially use **estimated spacing**. Use the source waveform, drag handles, numeric times or tap-to-time to correct each subtitle manually. Open a subtitle to change its source-time boundaries or complete text block.
4. Style the bottom overlay. In **Edited clips**, drag clips to reorder and their edges to trim. The Video panel also offers numeric trim, split, repeat, delete, aspect ratio, fit/center crop, volume/mute, and fades. Edits preserve the original source file. Undo/redo is available.
5. Save a `.guitarproject.json` backup. Reopen it and select the original video to relink. The full-file SHA-256 identity check detects a changed source; it never silently applies timings to another video.
6. Export using a locally supported format. MP4 requires H.264/AAC; WebM uses VP9/Opus. A format is disabled when the required encoders are missing. Audio is retained, including a silent track when muted.

Space plays/pauses; arrows seek by a second; Shift+arrows seek by a frame; Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo/redo. Shortcuts are guarded while typing.

New sessions include the **3-second tutorial intro by default**. Open **Style** and enter **Song title** and **Song artist** to complete it; uncheck **Add a 3-second intro** to export without the opening card. The card uses a large, heavy song title, a large extra-bold lime artist credit and an extra-bold **Tutorial Chord Guitar** badge over a neutral gradient and a still captured locally from the original video. Videos under 40 seconds use their midpoint; videos of 40 seconds or longer use 00:20. The intro is silent; existing edited clips, audio and four-row subtitles start after it. **Preview intro** seeks to the fixed opening segment. Title and artist are required for intro export. The complete output, including its intro, must fit the 10-minute export limit. Saved and recovered projects keep their chosen intro setting. Legacy projects without intro settings keep their original duration.

Use **Style → Save thumbnail PNG** to download the same design as a standard **1280×720** landscape image. It uses the current title, artist and captured source frame, and works even when the video is portrait/square or the intro is disabled. Title and artist are required. PNG creation stays in the browser and works offline after the app/fonts have loaded.

## Edit video clips

In **Edited clips**, select a clip to preview its start and open its Video controls. The Canvas section offers fit/fill, horizontal/vertical position and 1–3× zoom. Reset framing restores the centered source. These controls apply to the whole output, preserve timing, and are saved in project JSON; older version-one files default to centered 1× framing.

- Drag a clip body to reorder it. The drop marker shows the insertion point; release to apply. The timeline scrolls at either edge during a drag.
- Drag the left/right trim handles to remove or reveal source footage. Trims ripple: following clips move to close the gap. The scale stays fixed during the gesture, and handles snap to the 30 fps output grid with a minimum one-frame interval. Numeric source fields retain subframe seconds.
- Zoom up to 64× and scroll horizontally for short ranges. The waveform and lyric/chord markers follow the edited clip order.
- Use **Split** or **S** at the output playhead, **Repeat selected clip** to insert another occurrence, and **Ripple delete selected clip** to remove a range. If all ranges are removed, use Undo or **Restore full source**.
- Focus a clip body and use **Alt+Left/Right** to reorder, or **Delete/Backspace** to ripple delete. On a trim handle, arrows adjust by one output frame and Shift+arrows by 0.1 seconds. Typing into a field never triggers these destructive shortcuts.
- Each completed drag is one undo step. Escape or Ctrl/Cmd+Z cancels a drag; losing pointer capture or moving keyboard focus away also cancels it. Recovery autosave waits for release. Clip edits pause playback and keep the playhead at its bounded output position.

Selection follows clip identity through reordering and undo. Splits/repeats create independent clip IDs, while lyrics/chords retain their original source timestamps and appear in every matching occurrence. A cut inside a lyric line retains the active source chord; the next segment determines the overlay at the cut. Deleting the final clip clears the edited preview.

![Draggable video clips](docs/images/clips.png)

## Correct timing on the waveform

Switch from **Edited clips** to **Subtitle timing**. This view plays the original source, including sections removed from the assembled video. Source timing changes apply to every occurrence in edited/repeated clips; export uses the same source intervals.

- Zoom the waveform up to 64× and scroll horizontally. The waveform retains 20 ms peak detail, capped at 30,000 values; only the visible window is painted.
- Drag a complete subtitle to adjust its interval. Interior blocks keep their duration and adjust both neighbors; the first and last blocks keep the video edge fixed. Drag either shared edge to resize both adjacent subtitles.
- Focus a block or edge and use arrows for one frame, or Shift+arrows for 0.1 seconds. Numeric fields and **Set start at playhead** follow the same shared-boundary rule.
- Subtitles always join without gaps or overlaps. The first starts at zero, the last ends at the original video's duration, and edits clamp before any block becomes shorter than 40 ms (or an equal share of a very short source). Outer-boundary controls are disabled.
- Press Escape during a drag to restore the whole pre-drag state, including neighbors. A whole drag is one undo step.
- Select a subtitle, play the source, and press **T** or **Tap next subtitle** to mark its start and advance. The preceding subtitle ends at that start; the first remains at zero.
- Split a four-row subtitle between its two chord/lyric pairs at the playhead, or merge adjacent blocks up to four rows. **S** splits the selected subtitle in source timing, or the video clip in edited preview.
- **Shift all** moves interior boundaries by one uniform offset, keeping the video edges fixed; the actual clamped shift is reported.

Older projects with gaps or overlaps open with continuous intervals in their existing subtitle order; the next subtitle's start defines the shared boundary, clamped if necessary to keep durations positive. The complete original JSON remains downloadable as a backup. Raw text, spacing, subtitle text and clips are preserved. Previously saved timestamps remain usable, including projects created with the earlier Auto-sync feature.

Reapplying source text retains matching subtitle IDs and start anchors where possible, then joins the boundaries. Direct subtitle text edits preserve the raw import sheet; both remain in portable JSON.

## Local persistence and processing

- Zustand holds the active project in memory. Portable project JSON is the durable backup; media is not embedded in it.
- The **On-device library** opens/removes local project copies and downloads finalized retained outputs. Removing a local copy never deletes original media or files you downloaded/chose on disk.
- OPFS stores small recovery files, up to 50 library projects, job records and browser-generated exports. Web Locks and revision checks prevent silent concurrent-tab overwrites. Recovery can be unavailable or evicted, so keep your JSON backups.
- Source permissions/File objects do not survive a reload. Recovery restores edits and asks you to relink the video. Closing a tab interrupts analysis/export; it does not create a remote background job.
- Processing uses validated worker messages with immutable job/tab/project/revision IDs. Stale analysis cannot replace changed lyrics/timing. A synchronous export latch and cross-tab Web Locks prevent accidental concurrent heavy jobs. Stalls and worker failures preserve the project and offer retry; processing never resumes after tab closure.
- **Download local diagnostics** creates a small file with stage codes, elapsed time, random job IDs, revision numbers and capability flags. It omits names, project IDs, media, lyrics, paths and raw errors. Nothing is sent automatically.
- Export offers small/balanced/high quality (2/4/8 Mbps target video bitrate), probes audio/video encoders and the 48 kHz audio path, and checks estimated storage before encoding.
- Export writes progressively to a chosen filesystem destination when supported, otherwise to OPFS and then a browser download. **Clear export cache** removes app-owned cached exports after you have saved downloads; it preserves project recovery and original videos.
- A build-versioned service worker precaches all small shell/worker/font assets. Updates wait until editor tabs close; they never reload active work. Warmed editing and export work offline. After the normal waiting update activates, obsolete Auto-sync model/runtime caches are removed; project files and exports are preserved.

## Subtitle timing

Auto-sync is temporarily removed. Applying a chord sheet creates estimated, continuous subtitle intervals. Use **Subtitle timing** to review them against the original video. Dragging/resizing, numeric fields, tap timing, split/merge and global offsets remain available; neighbors always share boundaries.

The app has no timing-model downloads, inference worker, Transformers/ONNX dependency or emitted runtime assets. Earlier version-one projects retain their saved timestamps and original text. Historical `aligned` status is displayed as **Saved**; manually changing an interval marks the affected neighbors **Edited**. Earlier benchmark reports and pure developer matching/scoring helpers are retained as historical tools, outside the shipped application.

## Verification

```sh
npx playwright install --with-deps chromium
bash scripts/ci-local.sh
```

Browser tests also need `ffmpeg`/`ffprobe` for independent validation of the generated video/audio. To use an installed Chromium in Linux:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e
```

The tests exercise local editing, cue correction, undo/redo, JSON round-trip/relink, offline export and reload, malformed files, cancellation/retry, mute preservation, and concurrent-tab recovery. A generated VFR fixture additionally checks cut/reorder/repeat video colors, chord-overlay masks and audio frequencies through a real offline export. [Fixture provenance](tests/fixtures/README.md) records the synthetic inputs; no song or user recording is included.

See the [workflow/screens](docs/product.md), [project format](docs/project-format.md), [support matrix](docs/support.md), [privacy/license review](docs/privacy.md), [architecture](docs/architecture.md), [release guide](docs/release.md) and [validation evidence](docs/validation.md). CI runs format lint, strict types/build, core tests and browser tests on PRs.

## Current preview limits

- One video source; initial guardrails are 10 minutes, 500 MB, mono/stereo audio, and up to 4K source pixels. These are protective upper bounds, not validated promises for every device. Start with short 720p projects.
- 720p/1080p output with fit/fill, free crop positioning and zoom. Clip and source cue/chord dragging, trimming and zoom are available. The on-device library keeps up to 50 project copies and lists retained exports; portable JSON backups remain essential.
- The supported codec path is checked at runtime. Tested WebM output is documented; broad H.264/AAC/HEVC/VFR/rotation/device coverage remains open.
- Subtitle timing is manual. Estimated spacing is a starting point and must be checked against the performance.
- Static hosting must serve the generated modules/fonts with correct MIME types and adequate asset limits. The build rejects assets larger than 25 MiB. See the static [release/rollback guide](docs/release.md).

Song details appear on the intro/thumbnail. The tutorial body has no top-left title/key/capo overlay, including when an older project contains `song.show: true`. Bottom subtitle text, including pasted capo notes, is unchanged.
