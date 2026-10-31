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
        .filter((name) => !['/sw.js', '/_headers', '/asset-manifest.json'].includes(name))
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
