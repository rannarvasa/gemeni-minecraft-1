import { PNG } from 'pngjs';
import {
  FACE_NAMES,
  type CuboidElement,
  type ProjectData,
  type Vec3,
} from '../types/project.ts';
import {
  crossVec3,
  dotVec3,
  getCuboidLocalFaces,
  getCuboidWorldBoundingBox,
  normalizeVec3,
  rotatePointAroundPivot,
  subVec3,
} from '../geometry/math.ts';
import { PixelCanvas, type RGBA } from '../textures/pixelCanvas.ts';

export type PreviewView = 'front' | 'back' | 'left' | 'right' | 'iso';

interface CameraBasis {
  /** Unit vector pointing FROM target TOWARD the camera. */
  back: Vec3;
  right: Vec3;
  up: Vec3;
}

function getCameraBasis(view: PreviewView): CameraBasis {
  let back: Vec3;
  let worldUp: Vec3 = [0, 1, 0];
  switch (view) {
    case 'front':
      // Character faces +Z (south face), so front camera sits at +Z looking toward origin.
      back = [0, 0, 1];
      break;
    case 'back':
      back = [0, 0, -1];
      break;
    case 'right':
      // Character's anatomical right side is -X (RightArm).
      back = [-1, 0, 0];
      break;
    case 'left':
      // Character's anatomical left side is +X (LeftArm).
      back = [1, 0, 0];
      break;
    case 'iso':
      back = normalizeVec3([-0.72, 0.48, 0.85]);
      break;
  }
  const right = normalizeVec3(crossVec3(worldUp, back));
  const up = normalizeVec3(crossVec3(back, right));
  return { back, right, up };
}

interface ProjectedQuad {
  pts: Array<{ x: number; y: number; z: number; u: number; v: number }>;
  normal: Vec3;
  textureId: string;
}

function drawLine2D(
  buf: Uint8Array,
  zbuf: Float32Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: RGBA,
  zBias = 0.08,
): void {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const steps = Math.max(Math.abs(tx - cx), Math.abs(ty - cy), 1);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = Math.round(x0 + (x1 - x0) * t);
    const py = Math.round(y0 + (y1 - y0) * t);
    const pz = z0 + (z1 - z0) * t + zBias;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const idx = py * width + px;
    if (pz >= zbuf[idx]) {
      const pi = idx * 4;
      buf[pi] = color[0];
      buf[pi + 1] = color[1];
      buf[pi + 2] = color[2];
      buf[pi + 3] = color[3];
    }
  }
}

function rasterizeTriangle(
  buf: Uint8Array,
  zbuf: Float32Array,
  width: number,
  height: number,
  p0: { x: number; y: number; z: number; u: number; v: number },
  p1: { x: number; y: number; z: number; u: number; v: number },
  p2: { x: number; y: number; z: number; u: number; v: number },
  canvas: PixelCanvas,
  lightFactor: number,
): void {
  const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
  const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));

  const area = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
  if (Math.abs(area) < 1e-6) return;
  const invArea = 1 / area;

  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5;
      const w0 = ((p1.x - sx) * (p2.y - sy) - (p1.y - sy) * (p2.x - sx)) * invArea;
      const w1 = ((p2.x - sx) * (p0.y - sy) - (p2.y - sy) * (p0.x - sx)) * invArea;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

      const z = w0 * p0.z + w1 * p1.z + w2 * p2.z;
      const idx = py * width + px;
      if (z <= zbuf[idx]) continue;

      const u = w0 * p0.u + w1 * p1.u + w2 * p2.u;
      const v = w0 * p0.v + w1 * p1.v + w2 * p2.v;
      const texel = canvas.sampleNearestPixel(u, v);
      if (texel[3] < 16) continue;

      zbuf[idx] = z;
      const pi = idx * 4;
      buf[pi] = Math.max(0, Math.min(255, Math.round(texel[0] * lightFactor)));
      buf[pi + 1] = Math.max(0, Math.min(255, Math.round(texel[1] * lightFactor)));
      buf[pi + 2] = Math.max(0, Math.min(255, Math.round(texel[2] * lightFactor)));
      buf[pi + 3] = 255;
    }
  }
}

export interface RenderPreviewOptions {
  width?: number;
  height?: number;
  showWireframe?: boolean;
}

/**
 * Pure TypeScript headless software rasterizer rendering orthographic & isometric
 * cuboid previews directly to PNG buffers with crisp nearest-neighbor UVs.
 */
export function renderProjectPreview(
  project: ProjectData,
  view: PreviewView,
  options: RenderPreviewOptions = {},
): Buffer {
  const width = options.width ?? 384;
  const height = options.height ?? 384;
  const showWireframe = options.showWireframe ?? false;

  const buf = new Uint8Array(width * height * 4);
  const zbuf = new Float32Array(width * height);
  zbuf.fill(-Infinity);

  // Clean subtle studio gradient backdrop.
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    const r = Math.round(28 + (18 - 28) * t);
    const g = Math.round(33 + (21 - 33) * t);
    const b = Math.round(42 + (28 - 42) * t);
    for (let x = 0; x < width; x++) {
      const pi = (y * width + x) * 4;
      buf[pi] = r;
      buf[pi + 1] = g;
      buf[pi + 2] = b;
      buf[pi + 3] = 255;
    }
  }

  const textures = new Map<string, PixelCanvas>();
  for (const t of project.textures) {
    textures.set(t.id, PixelCanvas.fromPngBase64(t.pngBase64));
  }
  const fallbackTex = textures.get(project.primaryTextureId) ?? new PixelCanvas(16, 16, [200, 200, 200, 255]);

  const bbox = getCuboidWorldBoundingBox(project.elements.filter((e) => e.visibility !== false));
  const center: Vec3 = [
    (bbox.min[0] + bbox.max[0]) / 2,
    (bbox.min[1] + bbox.max[1]) / 2,
    (bbox.min[2] + bbox.max[2]) / 2,
  ];

  const basis = getCameraBasis(view);

  // Project every corner to fit view cleanly with generous margin.
  const projectPt = (world: Vec3): { x: number; y: number; z: number } => {
    const rel = subVec3(world, center);
    return {
      x: dotVec3(rel, basis.right),
      y: dotVec3(rel, basis.up),
      z: dotVec3(rel, basis.back),
    };
  };

  const groupById = new Map(project.groups.map((g) => [g.uuid, g]));
  const transformPointWithHierarchy = (point: Vec3, el: CuboidElement): Vec3 => {
    let p = rotatePointAroundPivot(point, el.origin, el.rotation);
    let cur = groupById.get(el.parentGroupId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.uuid)) {
      seen.add(cur.uuid);
      if (cur.rotation[0] !== 0 || cur.rotation[1] !== 0 || cur.rotation[2] !== 0) {
        p = rotatePointAroundPivot(p, cur.origin, cur.rotation);
      }
      cur = cur.parentId ? groupById.get(cur.parentId) : undefined;
    }
    return p;
  };

  let minPX = Infinity, maxPX = -Infinity, minPY = Infinity, maxPY = -Infinity;
  const visibleElements: CuboidElement[] = project.elements.filter((e) => e.visibility !== false);

  for (const el of visibleElements) {
    const localFaces = getCuboidLocalFaces(el);
    for (const face of FACE_NAMES) {
      for (const c of localFaces[face].corners) {
        const w = transformPointWithHierarchy(c, el);
        const p = projectPt(w);
        if (p.x < minPX) minPX = p.x;
        if (p.x > maxPX) maxPX = p.x;
        if (p.y < minPY) minPY = p.y;
        if (p.y > maxPY) maxPY = p.y;
      }
    }
  }

  if (!Number.isFinite(minPX)) {
    minPX = -8;
    maxPX = 8;
    minPY = -8;
    maxPY = 8;
  }

  const spanX = Math.max(1, maxPX - minPX);
  const spanY = Math.max(1, maxPY - minPY);
  const pad = 0.78;
  const scale = Math.min((width * pad) / spanX, (height * pad) / spanY);
  const midPX = (minPX + maxPX) / 2;
  const midPY = (minPY + maxPY) / 2;

  const toScreen = (world: Vec3): { x: number; y: number; z: number } => {
    const p = projectPt(world);
    return {
      x: width / 2 + (p.x - midPX) * scale,
      y: height / 2 - (p.y - midPY) * scale,
      z: p.z,
    };
  };

  // Draw crisp studio ground grid at y = 0.
  const gridColor: RGBA = [54, 64, 80, 255];
  const axisXColor: RGBA = [180, 72, 72, 255];
  const axisZColor: RGBA = [72, 128, 198, 255];
  const gridHalf = Math.max(12, Math.ceil(Math.max(bbox.size[0], bbox.size[2]) * 0.9));
  for (let i = -gridHalf; i <= gridHalf; i += 4) {
    const a1 = toScreen([i, 0, -gridHalf]);
    const b1 = toScreen([i, 0, gridHalf]);
    drawLine2D(buf, zbuf, width, height, a1.x, a1.y, a1.z - 200, b1.x, b1.y, b1.z - 200, i === 0 ? axisZColor : gridColor, 0);
    const a2 = toScreen([-gridHalf, 0, i]);
    const b2 = toScreen([gridHalf, 0, i]);
    drawLine2D(buf, zbuf, width, height, a2.x, a2.y, a2.z - 200, b2.x, b2.y, b2.z - 200, i === 0 ? axisXColor : gridColor, 0);
  }

  const keyLight = normalizeVec3([-0.45, 0.72, 0.55]);
  const fillLight = normalizeVec3([0.65, 0.25, -0.45]);

  const quads: ProjectedQuad[] = [];
  for (const el of visibleElements) {
    const localFaces = getCuboidLocalFaces(el);
    for (const face of FACE_NAMES) {
      const q = localFaces[face];
      const worldCorners = q.corners.map((c) => transformPointWithHierarchy(c, el));
      const e1 = subVec3(worldCorners[1], worldCorners[0]);
      const e2 = subVec3(worldCorners[2], worldCorners[0]);
      const normal = normalizeVec3(crossVec3(e2, e1)); // outward CCW normal
      const faceDot = dotVec3(normal, basis.back);
      if (!showWireframe && faceDot <= -0.02) continue;

      const fuv = el.faces[face];
      const [u1, v1, u2, v2] = fuv?.uv ?? [0, 0, 2, 2];
      // Slight inward half-epsilon prevents bleeding past exact UV island borders.
      const eps = 0.001;
      const uvCoords: Array<[number, number]> = [
        [u1 + eps, v1 + eps], // TL
        [u2 - eps, v1 + eps], // TR
        [u2 - eps, v2 - eps], // BR
        [u1 + eps, v2 - eps], // BL
      ];
      const screenPts = worldCorners.map((wc, idx) => {
        const sp = toScreen(wc);
        return { x: sp.x, y: sp.y, z: sp.z, u: uvCoords[idx][0], v: uvCoords[idx][1] };
      });
      quads.push({
        pts: screenPts,
        normal,
        textureId: fuv?.texture ?? project.primaryTextureId,
      });
    }
  }

  for (const quad of quads) {
    const canvas = textures.get(quad.textureId) ?? fallbackTex;
    const faceDot = dotVec3(quad.normal, basis.back);
    if (faceDot > -0.02) {
      const key = Math.max(0, dotVec3(quad.normal, keyLight));
      const fill = Math.max(0, dotVec3(quad.normal, fillLight));
      const lightFactor = Math.min(1.12, 0.56 + 0.44 * key + 0.16 * fill);
      rasterizeTriangle(buf, zbuf, width, height, quad.pts[0], quad.pts[1], quad.pts[2], canvas, lightFactor);
      rasterizeTriangle(buf, zbuf, width, height, quad.pts[0], quad.pts[2], quad.pts[3], canvas, lightFactor);
    }
    if (showWireframe) {
      const wire: RGBA = [120, 240, 255, 255];
      for (let i = 0; i < 4; i++) {
        const a = quad.pts[i];
        const b = quad.pts[(i + 1) % 4];
        drawLine2D(buf, zbuf, width, height, a.x, a.y, a.z, b.x, b.y, b.z, wire, 0.15);
      }
    }
  }

  // Draw crisp bone pivot markers when wireframe is enabled.
  if (showWireframe) {
    const pivotColor: RGBA = [255, 196, 60, 255];
    for (const grp of project.groups) {
      const p = toScreen(grp.origin);
      drawLine2D(buf, zbuf, width, height, p.x - 4, p.y, p.z + 200, p.x + 4, p.y, p.z + 200, pivotColor, 0.5);
      drawLine2D(buf, zbuf, width, height, p.x, p.y - 4, p.z + 200, p.x, p.y + 4, p.z + 200, pivotColor, 0.5);
    }
  }

  // Minimal corner label bar rendered cleanly in crisp 5x7 bitmap font.
  drawBitmapLabel(buf, width, height, 10, 10, view.toUpperCase(), [226, 232, 240, 255]);
  const statLabel = `${project.elements.length}C ${project.elements.length * 12}T`;
  drawBitmapLabel(buf, width, height, 10, height - 18, statLabel, [148, 163, 184, 255]);

  const png = new PNG({ width, height });
  png.data.set(buf);
  return PNG.sync.write(png);
}

const FONT_3X5: Record<string, string[]> = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['111', '100', '100', '100', '111'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['111', '100', '101', '101', '111'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  N: ['101', '111', '111', '111', '101'],
  O: ['111', '101', '101', '101', '111'],
  R: ['110', '101', '110', '101', '101'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  ' ': ['000', '000', '000', '000', '000'],
};

function drawBitmapLabel(
  buf: Uint8Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  text: string,
  color: RGBA,
): void {
  let cursor = startX;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_3X5[ch] ?? FONT_3X5[' '];
    for (let gy = 0; gy < glyph.length; gy++) {
      for (let gx = 0; gx < glyph[gy].length; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const px = cursor + gx * 2 + sx;
            const py = startY + gy * 2 + sy;
            if (px < 0 || py < 0 || px >= width || py >= height) continue;
            const pi = (py * width + px) * 4;
            buf[pi] = color[0];
            buf[pi + 1] = color[1];
            buf[pi + 2] = color[2];
            buf[pi + 3] = 255;
          }
        }
      }
    }
    cursor += 8;
  }
}
