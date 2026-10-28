import { describe, expect, it } from 'vitest';
import { frameRect } from '../src/lib/framing';
import { newProject, projectSchema } from '../src/lib/project';

describe('display-space framing', () => {
  it('fits, fills and pans to exact edges without changing source timing', () => {
    const p = newProject();
    expect(frameRect(640, 360, 720, 720, p)).toEqual({ x: 0, y: 157.5, width: 720, height: 405 });
    p.fit = 'cover';
    p.framing.x = 0;
    expect(frameRect(640, 360, 720, 720, p).x).toBeCloseTo(0);
    expect(frameRect(640, 360, 720, 720, p).width).toBe(1280);
    p.framing.x = 1;
    expect(frameRect(640, 360, 720, 720, p).x).toBe(-560);
    p.framing.zoom = 2;
    p.framing.y = 1;
    expect(frameRect(640, 360, 720, 720, p)).toEqual({
      x: -1840,
      y: -720,
      width: 2560,
      height: 1440,
    });
  });
  it('uses rotated display dimensions and migrates additive version-one settings', () => {
    const p = newProject();
    const { framing, ...older } = p;
    expect(projectSchema.parse(older).framing).toEqual(framing);
    expect(frameRect(360, 640, 720, 1280, p)).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    expect(projectSchema.safeParse({ ...p, framing: { ...framing, zoom: 4 } }).success).toBe(false);
  });
});
