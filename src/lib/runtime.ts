import runtime from 'virtual:chordcut-runtime';

// Static same-origin chunks keep every host asset below 25 MiB. The assembled
// bytes are authenticated against the installed/pinned ONNX package before use.
export async function localRuntime() {
  let cache: Cache | undefined;
  try {
    cache = await caches.open('chordcut-runtime-v1');
  } catch {
    /* Online/manual fallback remains available. */
  }
  const combined = new Uint8Array(runtime.size);
  let offset = 0;
  try {
    for (const url of runtime.urls) {
      let response = await cache?.match(url);
      if (!response) {
        response = await fetch(url);
        if (!response.ok)
          throw new Error(
            'Timing runtime download failed. Reconnect and retry, or use manual timing.',
          );
        try {
          await cache?.put(url, response.clone());
        } catch {
          /* Storage may be unavailable. */
        }
      }
      const part = new Uint8Array(await response.arrayBuffer());
      if (offset + part.length > combined.length)
        throw new Error('Timing runtime has an invalid size.');
      combined.set(part, offset);
      offset += part.length;
    }
    const actual = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', combined)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    if (offset !== runtime.size || actual !== runtime.digest)
      throw new Error(
        'Timing runtime integrity check failed. Reconnect and retry; manual timing is available.',
      );
    let moduleResponse = await cache?.match(runtime.module.url);
    if (!moduleResponse) {
      moduleResponse = await fetch(runtime.module.url);
      if (!moduleResponse.ok)
        throw new Error('Timing module download failed. Reconnect or use manual timing.');
      try {
        await cache?.put(runtime.module.url, moduleResponse.clone());
      } catch {
        /* Optional local cache. */
      }
    }
    const module = await moduleResponse.arrayBuffer();
    const moduleHash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', module)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    if (module.byteLength !== runtime.module.size || moduleHash !== runtime.module.digest)
      throw new Error(
        'Timing module integrity check failed. Reconnect and retry, or use manual timing.',
      );
    return {
      binary: combined,
      moduleUrl: URL.createObjectURL(new Blob([module], { type: 'text/javascript' })),
    };
  } catch (error) {
    await Promise.all([...runtime.urls, runtime.module.url].map((url) => cache?.delete(url))).catch(
      () => {},
    );
    throw error;
  }
}
