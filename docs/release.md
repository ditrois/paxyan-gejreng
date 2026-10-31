# Static beta deployment and rollback

The canonical source is `ditrois/youtube-chrod-gitar`. `.openai/hosting.json` retains the exact Sites identity and `static.directory: dist`; there are no database/storage/service bindings or application runtime secrets. New Sites are owner-private. Do not change the audience without the owner's instruction. The private hosting gate is separate from the client editor.

## Reproduce local CI

Use Node 24. Install FFmpeg/ffprobe and Playwright Chromium/system libraries once, then run:

```sh
npx playwright install --with-deps chromium
bash scripts/ci-local.sh
```

The script performs a clean `npm ci` with format lint, strict TypeScript/production build, core tests and actual browser checks. The workflow in `.github/workflows/checks.yml` uses the same checks. In a cloud account without root, use preinstalled system libraries/FFmpeg and `npx playwright install chromium`. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` may select an installed browser. A running preview on port 4173 must be stopped before CI.

GitHub-hosted Actions have been blocked before starting by account billing/spending limits. A passing local cloud run is reported separately. The user authorized normal merges after local checks; protections must not be changed or bypassed.

Optional reproducible release experiments:

```sh
npm run benchmark:export -- 60
npm run benchmark:export -- 599
```

Export experiments process local files and record independent media/resource checks. Auto-sync is deferred, and the browser inference smoke runner has been removed. Historical automatic draft files can still be scored by the developer-only `npm run benchmark:timing`; they are not current feature acceptance evidence. See [historical timing tooling](timing-benchmark.md).

## Build and publish

1. Complete checks on the exact GitHub head, merge normally with an expected head SHA, and verify the merge tree is identical. Preserve the Site ID; never create a replacement Site to retry deployment.
2. Synchronize the validated source into the Site's configured source repository. Use a fresh short-lived Site credential through stdin only. No credential belongs in Git config, source, archives or logs. For Work-proxy credentials, ordinary Git receives authentication outside the executor; do not add a token/header.
3. Build from that exact pushed source commit with `npm ci`/`npm run build`. Source history may differ from GitHub, but application source must match the accepted GitHub tree. Record the canonical GitHub SHA and Site source SHA separately.
4. Package only `.openai/hosting.json` and `dist/` in a tar archive. Do not package source videos, local project/diagnostic files, dependencies, Git metadata, `.env` or credentials. Check the archive list and keep it unchanged through save.
5. Preserve the current audience and use the matching native save/deploy flow (the existing Site is public), passing its exact project ID, pushed source SHA and local archive. Retain saved-version/deployment IDs. Poll only pending/building/publishing results; a terminal succeeded URL proves deployment, not a complete editing workflow.
6. Record the resulting URL/version/source/verification on issue #23. Run anonymous public-host import/recovery/local-export smoke checks; never label local checks as hosted checks.

All individual assets are below 25 MiB; the build fails on oversized assets or unreplaced service-worker templates. The shipped app has no inference worker, model SDK or ONNX runtime assets. The asset manifest lists only the editing/export shell.

`public/_headers` contains security/cache policy. The native static host ignores it, so the build also adds the effective main-document CSP/no-referrer metadata. Connections are same-origin; no model-host exceptions or WebAssembly evaluation permission are needed. HTTP-only controls need a header-configurable host. Serve HTML/worker/manifest with revalidation, hashed assets with immutable caching, and JavaScript with valid module MIME types.

## Offline updates and rollback

The build emits an asset manifest and shell hash. Installation precaches all small JS/worker/font/license assets; obsolete Auto-sync model/runtime caches are removed on normal activation, preserving OPFS projects and outputs. The service worker never calls `skipWaiting` or reloads a working editor. Each active build serves its own immutable cached index/assets. Close all editor tabs after saving JSON to allow a waiting update to activate. The current and preceding shell caches are retained; browser eviction can still remove them.

The shell identity includes the service-worker template as well as its assets. Hosts that redirect `/index.html` to `/` produce a redirected cached response; navigation responses are reconstructed with the same cached bytes/status/headers so the browser accepts online/offline reloads. The browser update/rollback fixture reproduces this canonical redirect and checks both reload paths.

To roll back, select the exact preceding **archive-backed** saved Site version and deploy it to the same Site with its existing audience. Do not rebuild an old commit with changed dependency inputs, create another Site, change access, or upload user media. Confirm the native terminal result and record its version/source SHA. Save JSON/close all tabs before checking the rolled-back build so an active old worker is not mistaken for a deployment failure. Re-deploy the desired saved version to roll forward. Keep the last known-good archive and `npm` lockfile.

## Release checklist

- [x] Client-only editing/export, validated JSON, relink identity, OPFS conflicts, recovery and backup paths implemented.
- [x] Real offline export, cancel/retry, file-handle finalization, worker/quota/permission/stall failures exercised locally.
- [x] Generated 60/599-second resource runs and independently decoded parity/audio checks recorded.
- [x] Bundled font/library licenses and security/header decisions documented.
- [x] Local CI-equivalent checks and production artifacts are recorded per release on #23; earlier inference evidence is historical.
- [x] Private static publication and owner-authorized hosted online editing/export checks recorded on #23.
- [x] Public-host offline editing/recovery/export verified; release provenance is recorded on #23.
- Auto-sync and its singing benchmark (#3/#9) are deferred at the user’s request, not accepted as passed.
- [ ] Physical target-browser/device, screen-reader/manual accessibility checks and three real guitar-creator pilots (#21/#23).

The initial successful private deployment is recorded in `public/release.json` as a historical baseline (canonical/Site source commits, saved version/deployment IDs and build digests). Later releases preserve that baseline rather than representing it as the current deployment. The browser update regression builds two actual static artifacts, keeps a new worker waiting while unapplied text survives, closes all tabs after committing, restores the saved project offline under the new shell, and switches back to the earlier shell without clearing local projects or either retained shell cache. Native saved-version rollout/rollback results are recorded on #23.

A preview may be published for evaluation while these final beta acceptance gates stay open. Do not close roadmap #1 or represent unmeasured creator/device/accuracy gates as complete.
