import regular from '@fontsource/noto-sans/files/noto-sans-latin-600-normal.woff2?url';
import bold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2?url';

export const CANVAS_FONT = '"Chordcut Sans", Arial, sans-serif';
let loading: Promise<void> | undefined;
export function loadFonts() {
  return (loading ??= (async () => {
    const fonts =
      (globalThis as unknown as { fonts?: FontFaceSet; document?: Document }).document?.fonts ??
      (globalThis as unknown as { fonts: FontFaceSet }).fonts;
    for (const [url, weight] of [
      [regular, '600'],
      [bold, '700'],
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
      const face = new FontFace('Chordcut Sans', await response.arrayBuffer(), { weight });
      fonts.add(await face.load());
    }
  })().catch((error) => {
    loading = undefined;
    throw error;
  }));
}
