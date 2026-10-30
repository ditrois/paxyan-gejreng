import regular from '@fontsource/noto-sans/files/noto-sans-latin-600-normal.woff2?url';
import bold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2?url';
import heavy from '@fontsource/noto-sans/files/noto-sans-latin-900-normal.woff2?url';
import mono from '@fontsource/noto-sans-mono/files/noto-sans-mono-latin-600-normal.woff2?url';

export const CANVAS_FONT = '"Chordcut Sans", Arial, sans-serif';
export const TEXT_FONT = '"Chordcut Mono", monospace';
let loading: Promise<void> | undefined;
export function loadFonts() {
  return (loading ??= (async () => {
    const fonts =
      (globalThis as unknown as { fonts?: FontFaceSet; document?: Document }).document?.fonts ??
      (globalThis as unknown as { fonts: FontFaceSet }).fonts;
    for (const [url, weight, family] of [
      [regular, '600', 'Chordcut Sans'],
      [bold, '700', 'Chordcut Sans'],
      [heavy, '900', 'Chordcut Sans'],
      [mono, '600', 'Chordcut Mono'],
    ]) {
      const absolute = new URL(url, self.location.href).href;
      let cache: Cache | undefined;
      try {
        cache = await caches.open('chordcut-fonts-v1');
      } catch {
        /* Online font loading remains available. */
      }
      const response = (await cache?.match(absolute)) ?? (await fetch(absolute));
      if (!response.ok)
        throw new Error('The display font could not load. Reconnect once before exporting.');
      await cache?.put(absolute, response.clone()).catch(() => {});
      const face = new FontFace(family, await response.arrayBuffer(), { weight });
      fonts.add(await face.load());
    }
  })().catch((error) => {
    loading = undefined;
    throw error;
  }));
}
