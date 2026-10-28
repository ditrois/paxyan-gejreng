#!/usr/bin/env bash
set -euo pipefail
# Same dependency/build/core/browser checks as .github/workflows/checks.yml.
# Install Chromium/OS libraries and ffmpeg once beforehand (see docs/release.md).
export ONNXRUNTIME_NODE_INSTALL=skip
export CI=true
npm ci
npm run ci
