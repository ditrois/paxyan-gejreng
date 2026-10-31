export function EditorHelp() {
  return (
    <div className="editor-help">
      <p>
        Open a video, add lyrics with chords, review the timing, then export a tutorial on your
        device.
      </p>
      <h3>Lyrics and timing</h3>
      <p>
        Each subtitle keeps two chord/lyric pairs together as one four-row text block, with one
        start/end interval. Spaces and indentation stay together in preview and export. Blank lines
        stay in your source sheet without ending a subtitle early; headings and final incomplete
        blocks remain shorter. Intro, melody/music and outro sections keep their chord-only
        continuation rows together, up to four rows, without shifting the following verse. Wrapped
        lyric lines stay with their chord; capo notes, spoken labels and key-version separators keep
        their own blocks. Unlabelled instrumentals stay apart from the following verse. Older
        projects open as text blocks automatically. Their complete original is kept as a
        downloadable backup. Matching outer timings are carried over and marked for review. There is
        no separate chord editor or format selection. Apply lyrics updates blocks directly.
      </p>
      <p>
        Timing boundaries are shared: moving or resizing a subtitle adjusts its neighbors, with no
        gaps or overlaps. Numeric times, arrow keys, tap timing and Shift all use the same rule. The
        first subtitle starts at zero and the last ends with the source video. Edits stop before a
        neighbor becomes empty. A whole drag, including its neighbors, is one undo step.
      </p>
      <p>
        New subtitles start with estimated spacing. Use Subtitle timing to adjust them against your
        original video with the waveform, subtitle handles, numeric times or tap-to-time.
      </p>
      <h3>Intro and thumbnail</h3>
      <p>
        In Style, enter the song title and artist to create a title card with a large, extra-bold
        tutorial caption and artist credit over a frame from your video. New projects include the
        three-second intro by default; turn it off in Style if needed. Save thumbnail PNG downloads
        the same design as a 1280×720 image, even for portrait videos or when the intro is off.
        Videos under 40 seconds use their midpoint frame; longer sources use 00:20.
      </p>
      <h3>Video and audio</h3>
      <p>
        Drag clips to reorder, drag their edges to trim, and use Split or Repeat. Cues follow their
        original source seconds through cuts and repeats. Style controls set readable bottom lyrics
        and chord colors. Video controls offer aspect ratio, crop/zoom, volume, mute and output
        fades.
      </p>
      <h3>Save and recover</h3>
      <p>
        Download a project JSON backup and keep its original video. Reopening requires selecting the
        same video again. The on-device library and recovery files can be cleared or evicted by your
        browser. Closing or sleeping the tab interrupts processing; relink the video and start a
        fresh job after recovery.
      </p>
      <h3>Export and browser support</h3>
      <p>
        Use a current desktop Chrome or Edge browser on HTTPS or localhost; available codecs are
        checked on your device. Start with a short 720p take on a desktop with 8 GB or more RAM. The
        protective limits are 10 minutes, 500 MB, mono/stereo audio and up to 4K source pixels.
        These caps do not guarantee that every device can process them.
      </p>
      <p>
        MP4 needs H.264 and, when the source has audio, AAC encoding. Choose WebM if MP4 is
        unavailable. Audio is never silently dropped. Export uses a fixed snapshot, so later edits
        require another export. Keep the tab open. Save browser downloads before clearing retained
        exports; discard any incomplete file in a chosen destination after failure.
      </p>
      <h3>Keyboard</h3>
      <p>
        Space: play/pause. Arrows: seek one second; Shift+arrows: one frame. S: split the clip or
        selected source cue. T: tap the next lyric in source timing. Ctrl/Cmd+Z: undo;
        Ctrl/Cmd+Shift+Z: redo. Escape: cancel a drag or close a dialog. Focus a clip and press
        Alt+Left/Right to reorder, or Delete to ripple delete. Typing in fields does not trigger
        timeline shortcuts.
      </p>
      <h3>Privacy and offline use</h3>
      <p>
        There are no application accounts, databases, media uploads or automatic telemetry. Video,
        audio, lyrics, project files and rendering stay in your browser. Opening the website
        downloads static app assets. Once the app and fonts have loaded successfully, editing and
        export can work offline. Your browser may still evict its storage.
      </p>
      <p>
        Local diagnostics download only when requested and omit media, lyrics, names and paths.
        Share that file only if you choose. Clearing the export cache preserves projects, original
        videos and downloaded exports.
      </p>
      <p>
        <a href="/licenses/NOTICE.txt" target="_blank" rel="noreferrer">
          Third-party licenses and notices
        </a>
      </p>
    </div>
  );
}
