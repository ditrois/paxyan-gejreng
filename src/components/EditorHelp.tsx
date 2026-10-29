export function EditorHelp() {
  return (
    <div className="editor-help">
      <p>
        Open a video, add lyrics with chords, review the timing, then export a tutorial on your
        device.
      </p>
      <h3>Lyrics and timing</h3>
      <p>
        Plain text is the default: two chord/lyric pairs stay in one four-row subtitle. Spaces,
        indentation and chord rows stay together in the multiline editor, preview and export, with
        one start/end interval for the whole block. Blank lines separate blocks; headings and a
        final incomplete block remain shorter. A fixed-width font preserves columns. Existing
        projects keep their saved format. To change one, select Plain text and Apply lyrics; this
        regroups the source sheet and resets its timing estimates as one undoable change. Separate
        chord events remain available for older projects. New timings always need review.
      </p>
      <p>
        Auto-sync downloads a multilingual model and runtime on first use (about 70 MB total). It
        matches your supplied words locally; singing and repeated choruses often need correction.
        Compatibility mode works without a GPU. If download or analysis fails, use the source
        waveform, line/chord handles, numeric times, or tap-to-time.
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
        downloads static assets; Auto-sync additionally downloads public model files. Once the app
        and timing assets have downloaded successfully, they can work offline. Your browser may
        still evict its storage.
      </p>
      <p>
        Local diagnostics download only when requested and omit media, lyrics, names and paths.
        Share that file only if you choose. Clearing timing downloads preserves projects, original
        videos and downloaded exports; the next Auto-sync needs an internet connection again.
      </p>
      <p>
        <a href="/licenses/NOTICE.txt" target="_blank" rel="noreferrer">
          Third-party licenses and notices
        </a>
      </p>
    </div>
  );
}
