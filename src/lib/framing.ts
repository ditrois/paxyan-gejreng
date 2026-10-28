import type { Project } from './project';

/** One display-space transform for oriented source pixels, CSS preview and worker Canvas. */
export function frameRect(
  iw: number,
  ih: number,
  w: number,
  h: number,
  p: Pick<Project, 'fit' | 'framing'>,
) {
  const scale =
    (p.fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih)) * p.framing.zoom;
  const width = iw * scale,
    height = ih * scale;
  return { x: (w - width) * p.framing.x, y: (h - height) * p.framing.y, width, height };
}

export function previewFrame(p: Project, w: number, h: number) {
  const rect = frameRect(p.source?.width ?? w, p.source?.height ?? h, w, h, p);
  return {
    left: `${(rect.x / w) * 100}%`,
    top: `${(rect.y / h) * 100}%`,
    width: `${(rect.width / w) * 100}%`,
    height: `${(rect.height / h) * 100}%`,
    objectFit: 'fill' as const,
  };
}
