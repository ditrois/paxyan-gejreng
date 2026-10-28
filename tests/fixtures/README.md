# Synthetic media fixtures

These files contain generated patterns and tones, not songs, user recordings or downloaded media.

- `source.webm`: the original six-second 640 × 360 VP9/Opus test pattern with a visible timer and sine audio.
- `source-rotated.mp4`: 1.5 seconds of the same pattern encoded as H.264, without audio, with an actual 90° MP4 display matrix. It exercises oriented 360 × 640 import and 1080 × 1920 framed export.
- `source-vfr.webm`: three two-second sections: red at 12 fps/220 Hz, lime at 24 fps/440 Hz, and blue at 15 fps/880 Hz. Tests inspect actual frame timestamps, then verify the edited export's colors, audio frequencies, cue masks and duration independently with FFmpeg/ffprobe.

The VFR fixture was generated with:

```sh
ffmpeg -v error \
  -f lavfi -i color=c=red:s=640x360:r=12:d=2 \
  -f lavfi -i color=c=lime:s=640x360:r=24:d=2 \
  -f lavfi -i color=c=blue:s=640x360:r=15:d=2 \
  -f lavfi -i sine=frequency=220:sample_rate=48000:duration=2 \
  -f lavfi -i sine=frequency=440:sample_rate=48000:duration=2 \
  -f lavfi -i sine=frequency=880:sample_rate=48000:duration=2 \
  -filter_complex '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v];[3:a][4:a][5:a]concat=n=3:v=0:a=1[a]' \
  -map '[v]' -map '[a]' -fps_mode vfr \
  -c:v libvpx-vp9 -deadline realtime -cpu-used 6 -threads 2 -b:v 150k \
  -c:a libopus -b:a 64k -y tests/fixtures/source-vfr.webm
```

Container/audio priming can shift the first encoded timestamp slightly; tests compare source seconds and sample away from color boundaries instead of treating VFR samples as source frame indices. The fixture is a focused regression check, not a browser/device or real-tutorial benchmark.

The rotated fixture uses `ffmpeg -i tests/fixtures/source.webm -t 1.5 -an -c:v libx264 -threads 2 -pix_fmt yuv420p /tmp/unrotated.mp4`, then `ffmpeg -display_rotation 90 -i /tmp/unrotated.mp4 -c copy tests/fixtures/source-rotated.mp4`. Its display matrix is checked with ffprobe; merely naming a file “rotated” is not the test.

- `source-silent.webm`: two seconds of the generated 640 × 360 pattern plus an Opus mono silence track (`anullsrc=r=48000:cl=mono`), for the pre-model silence/manual-review path.
- `source-44100.mp4`: two seconds of generated H.264 test pattern and a 440 Hz AAC mono tone at 44.1 kHz. It verifies explicit resampling to the 48 kHz Opus encoder path and output gain/fades. Both were generated locally with FFmpeg lavfi sources, not obtained from recordings.
