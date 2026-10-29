import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import type { Plugin } from 'vite';

export const securityHeaders = Object.fromEntries(
  readFileSync(resolve('public/_headers'), 'utf8')
    .split('\n')
    .filter(
      (line) =>
        line.startsWith('  ') &&
        !line.includes('Cache-Control:') &&
        !line.includes('Content-Type:'),
    )
    .map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
);

const runtimeVersion = '1.31.0-dev.20260914-8d85527a0';
const installedRuntime = JSON.parse(
  readFileSync(resolve('node_modules/onnxruntime-web/package.json'), 'utf8'),
).version;
if (installedRuntime !== runtimeVersion)
  throw new Error('Review and pin the ONNX runtime version before changing its asset loader.');
const filename = 'ort-wasm-simd-threaded.asyncify.wasm';
const bytes = readFileSync(resolve('node_modules/onnxruntime-web/dist', filename));
const digest = createHash('sha256').update(bytes).digest('hex');
const parts = [bytes.subarray(0, 19 * 1024 ** 2), bytes.subarray(19 * 1024 ** 2)];
const urls = parts.map((_, n) => `/runtime/ort-${digest.slice(0, 16)}-${n}.bin`);
const moduleBytes = readFileSync(
  resolve('node_modules/onnxruntime-web/dist', filename.replace('.wasm', '.mjs')),
);
const moduleDigest = createHash('sha256').update(moduleBytes).digest('hex');
const moduleAsset = {
  url: `/runtime/ort-${moduleDigest.slice(0, 16)}.mjs`,
  digest: moduleDigest,
  size: moduleBytes.length,
};
const virtualId = 'virtual:chordcut-runtime';

// The pinned SDK includes a default new URL() even when wasmBinary is supplied.
// Keep that unreachable fallback valid, without emitting an oversized duplicate.
export function runtimeAssets(emit: boolean): Plugin {
  return {
    name: 'chordcut-runtime-assets',
    enforce: 'pre',
    resolveId(id) {
      if (id === virtualId) return '\0' + id;
    },
    load(id) {
      if (id === '\0' + virtualId)
        return `export default ${JSON.stringify({ urls, digest, size: bytes.length, version: runtimeVersion, module: moduleAsset })};`;
    },
    transform(code, id) {
      if (!id.includes('/onnxruntime-web/dist/ort.webgpu.bundle.min.mjs')) return;
      const expression = `new URL("${filename}",import.meta.url).href`;
      if (!code.includes(expression))
        throw new Error('Pinned ONNX runtime asset contract changed. Review the binary loader.');
      return code
        .split(expression)
        .join(
          JSON.stringify(
            `https://cdn.jsdelivr.net/npm/onnxruntime-web@${runtimeVersion}/dist/${filename}`,
          ),
        );
    },
    configureServer(server) {
      if (!emit) return;
      server.middlewares.use((request, response, next) => {
        if (request.url === moduleAsset.url) {
          response.setHeader('Content-Type', 'text/javascript');
          response.end(moduleBytes);
          return;
        }
        const n = urls.indexOf(request.url ?? '');
        if (n < 0) {
          next();
          return;
        }
        response.setHeader('Content-Type', 'application/octet-stream');
        response.setHeader('Content-Length', parts[n].length);
        response.end(parts[n]);
      });
    },
    generateBundle() {
      if (!emit) return;
      parts.forEach((source, n) =>
        this.emitFile({ type: 'asset', fileName: urls[n].slice(1), source }),
      );
      this.emitFile({ type: 'asset', fileName: moduleAsset.url.slice(1), source: moduleBytes });
    },
  };
}

export function staticRelease(): Plugin {
  let out = '';
  return {
    name: 'chordcut-static-release',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler() {
        // Static hosts may ignore _headers. Keep the main document protected
        // without adding an application server. frame-ancestors is HTTP-only.
        const documentPolicy = securityHeaders['Content-Security-Policy'].replace(
          /; frame-ancestors[^;]*/,
          '',
        );
        return [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: documentPolicy },
            injectTo: 'head-prepend',
          },
          {
            tag: 'meta',
            attrs: { name: 'referrer', content: 'no-referrer' },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
    configResolved(config) {
      out = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files: string[] = [];
      function walk(dir: string) {
        for (const name of readdirSync(dir)) {
          const path = resolve(dir, name),
            stat = statSync(path);
          if (stat.isDirectory()) walk(path);
          else {
            if (stat.size > 25 * 1024 ** 2)
              throw new Error(`Static asset exceeds 25 MiB: ${relative(out, path)}`);
            files.push('/' + relative(out, path).replaceAll('\\', '/'));
          }
        }
      }
      walk(out);
      const shell = files
        .filter(
          (name) =>
            !name.startsWith('/runtime/') &&
            !['/sw.js', '/_headers', '/asset-manifest.json'].includes(name),
        )
        .sort();
      const swTemplate = readFileSync(resolve('public/sw.js'), 'utf8');
      const hash = createHash('sha256').update(swTemplate);
      for (const name of shell) hash.update(name).update(readFileSync(resolve(out, name.slice(1))));
      const version = hash.digest('hex').slice(0, 16);
      writeFileSync(
        resolve(out, 'asset-manifest.json'),
        JSON.stringify(
          {
            version,
            shell,
            runtime: {
              version: runtimeVersion,
              digest,
              size: bytes.length,
              urls,
              module: moduleAsset,
            },
          },
          null,
          2,
        ),
      );
      const sw = swTemplate
        .replace(/['"]__BUILD_VERSION__['"]/, JSON.stringify(version))
        .replace(/['"]__PRECACHE_URLS__['"]/, JSON.stringify(shell));
      if (sw.includes('__BUILD_VERSION__') || sw.includes('__PRECACHE_URLS__'))
        throw new Error('Service-worker template was not replaced.');
      writeFileSync(resolve(out, 'sw.js'), sw);
    },
  };
}
