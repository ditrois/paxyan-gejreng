export const canProcessVideo = () =>
  typeof Worker !== 'undefined' &&
  typeof VideoDecoder !== 'undefined' &&
  typeof OffscreenCanvas !== 'undefined' &&
  isSecureContext;
export function BrowserSupport() {
  if (!canProcessVideo())
    return (
      <p className="subtle-warning support-note" role="alert">
        Video processing needs a secure page and a current desktop Chrome or Edge browser. You can
        still open and save project JSON files here.
      </p>
    );
  if (typeof VideoEncoder === 'undefined')
    return (
      <p className="subtle-warning support-note" role="alert">
        This browser can preview and edit supported video, but cannot export video. Save your JSON
        project and open it in a supported desktop browser to export.
      </p>
    );
  if (!navigator.storage?.getDirectory || !navigator.locks)
    return (
      <p className="subtle-warning support-note">
        Automatic local recovery is unavailable here. Keep JSON backups; export requires a supported
        file destination or browser storage.
      </p>
    );
  return null;
}
