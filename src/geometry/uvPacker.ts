import {
  FACE_NAMES,
  type CuboidElement,
  type CuboidFaces,
  type FaceName,
  type ProjectData,
} from '../types/project.ts';
import { computeCuboidDimensions } from './math.ts';
import { PixelCanvas } from '../textures/pixelCanvas.ts';

export interface UVOverlap {
  aElement: string;
  aFace: FaceName;
  bElement: string;
  bFace: FaceName;
  rect: [number, number, number, number];
}

export function getPxPerUnit(pixelDensity: number): number {
  if (pixelDensity >= 128) return 4;
  if (pixelDensity >= 64) return 4;
  // Standard 32 px/block = 2 px per Blockbench unit (16 units = 1 block).
  return 2;
}

export function nextPowerOfTwo(n: number): number {
  let p = 32;
  while (p < n) p *= 2;
  return p;
}

export function getFacePixelSize(
  el: Pick<CuboidElement, 'from' | 'to'>,
  face: FaceName,
  pxPerUnit: number,
): [number, number] {
  const [dx, dy, dz] = computeCuboidDimensions(el);
  let wUnits = dx;
  let hUnits = dy;
  switch (face) {
    case 'north':
    case 'south':
      wUnits = dx;
      hUnits = dy;
      break;
    case 'east':
    case 'west':
      wUnits = dz;
      hUnits = dy;
      break;
    case 'up':
    case 'down':
      wUnits = dx;
      hUnits = dz;
      break;
  }
  const w = Math.max(2, Math.round(wUnits * pxPerUnit));
  const h = Math.max(2, Math.round(hUnits * pxPerUnit));
  return [w, h];
}

interface PlacedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: PlacedRect, b: PlacedRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function growProjectTexture(project: ProjectData, minW: number, minH: number): void {
  const targetW = nextPowerOfTwo(Math.max(project.resolution.width, minW));
  const targetH = nextPowerOfTwo(Math.max(project.resolution.height, minH));
  if (targetW === project.resolution.width && targetH === project.resolution.height) {
    return;
  }
  project.resolution.width = targetW;
  project.resolution.height = targetH;
  for (const tex of project.textures) {
    if (tex.id === project.primaryTextureId) {
      const canvas = PixelCanvas.fromPngBase64(tex.pngBase64);
      const expanded = canvas.expandPreservingPixels(targetW, targetH);
      tex.width = expanded.width;
      tex.height = expanded.height;
      tex.pngBase64 = expanded.toPngBase64();
    }
  }
}

/**
 * Allocates non-overlapping per-face UV rectangles for a single cuboid on the
 * project's primary atlas, expanding the power-of-two atlas if needed.
 */
export function allocateCuboidUVs(
  project: ProjectData,
  el: Pick<CuboidElement, 'from' | 'to'>,
  textureId?: string,
  gutter = 1,
): CuboidFaces {
  const pxPerUnit = getPxPerUnit(project.meta.pixelDensity);
  const tid = textureId ?? project.primaryTextureId;

  const occupied: PlacedRect[] = [];
  for (const existing of project.elements) {
    for (const face of FACE_NAMES) {
      const f = existing.faces[face];
      if (!f || (f.texture && f.texture !== tid)) continue;
      const x0 = Math.min(f.uv[0], f.uv[2]);
      const y0 = Math.min(f.uv[1], f.uv[3]);
      const x1 = Math.max(f.uv[0], f.uv[2]);
      const y1 = Math.max(f.uv[1], f.uv[3]);
      occupied.push({
        x: x0 - gutter,
        y: y0 - gutter,
        w: Math.max(1, x1 - x0) + gutter * 2,
        h: Math.max(1, y1 - y0) + gutter * 2,
      });
    }
  }

  let cursorX = project.uvCursor?.x ?? gutter;
  let cursorY = project.uvCursor?.y ?? gutter;
  let shelfHeight = project.uvCursor?.shelfHeight ?? 0;

  const faces = {} as CuboidFaces;
  for (const face of FACE_NAMES) {
    const [fw, fh] = getFacePixelSize(el, face, pxPerUnit);

    // Search forward from cursor using shelf packing, growing atlas only if needed.
    let placed = false;
    let attempts = 0;
    while (!placed && attempts < 10) {
      attempts++;
      let x = cursorX;
      let y = cursorY;
      let sh = shelfHeight;
      const atlasW = project.resolution.width;
      const atlasH = project.resolution.height;

      while (y + fh + gutter <= atlasH) {
        if (x + fw + gutter > atlasW) {
          x = gutter;
          y += Math.max(sh, 1) + gutter;
          sh = 0;
          continue;
        }
        const candidate: PlacedRect = { x, y, w: fw, h: fh };
        let hit: PlacedRect | undefined;
        for (const r of occupied) {
          if (rectsOverlap(candidate, r)) {
            hit = r;
            break;
          }
        }
        if (!hit) {
          faces[face] = {
            uv: [x, y, x + fw, y + fh],
            texture: tid,
          };
          occupied.push(candidate);
          cursorX = x + fw + gutter;
          cursorY = y;
          shelfHeight = Math.max(sh, fh);
          placed = true;
          break;
        }
        x = Math.max(x + 1, hit.x + hit.w + gutter);
        sh = Math.max(sh, fh);
      }

      if (!placed) {
        // Grow atlas keeping it square-ish power-of-two.
        if (project.resolution.width <= project.resolution.height) {
          growProjectTexture(project, project.resolution.width * 2, project.resolution.height);
        } else {
          growProjectTexture(project, project.resolution.width, project.resolution.height * 2);
        }
        cursorX = gutter;
        cursorY = gutter;
        shelfHeight = 0;
      }
    }
  }

  project.uvCursor = { x: cursorX, y: cursorY, shelfHeight };
  return faces;
}

/**
 * Re-packs every cuboid in a project into a tight, non-overlapping power-of-two atlas
 * sorted tallest-first for optimal pixel packing.
 */
export function repackAllUVs(project: ProjectData, gutter = 1): void {
  const pxPerUnit = getPxPerUnit(project.meta.pixelDensity);
  interface Item {
    el: CuboidElement;
    face: FaceName;
    w: number;
    h: number;
    area: number;
  }
  const items: Item[] = [];
  for (const el of project.elements) {
    for (const face of FACE_NAMES) {
      const [w, h] = getFacePixelSize(el, face, pxPerUnit);
      items.push({ el, face, w, h, area: w * h });
    }
  }
  items.sort((a, b) => b.h - a.h || b.w - a.w);

  const totalArea = items.reduce((acc, it) => acc + (it.w + gutter) * (it.h + gutter), 0);
  let atlasW = nextPowerOfTwo(Math.max(project.resolution.width, Math.ceil(Math.sqrt(totalArea * 1.15))));
  let atlasH = nextPowerOfTwo(Math.max(project.resolution.height, Math.ceil(Math.sqrt(totalArea * 1.15))));

  while (true) {
    let x = gutter;
    let y = gutter;
    let rowH = 0;
    let fits = true;
    const placements: Array<{ item: Item; x: number; y: number }> = [];

    for (const item of items) {
      if (item.w + gutter * 2 > atlasW) {
        fits = false;
        break;
      }
      if (x + item.w + gutter > atlasW) {
        x = gutter;
        y += rowH + gutter;
        rowH = 0;
      }
      if (y + item.h + gutter > atlasH) {
        fits = false;
        break;
      }
      placements.push({ item, x, y });
      x += item.w + gutter;
      rowH = Math.max(rowH, item.h);
    }

    if (fits) {
      project.resolution.width = atlasW;
      project.resolution.height = atlasH;
      const tex = project.textures.find((t) => t.id === project.primaryTextureId);
      if (tex) {
        const canvas = PixelCanvas.fromPngBase64(tex.pngBase64).expandPreservingPixels(atlasW, atlasH);
        tex.width = canvas.width;
        tex.height = canvas.height;
        tex.pngBase64 = canvas.toPngBase64();
      }
      for (const p of placements) {
        p.item.el.faces[p.item.face] = {
          uv: [p.x, p.y, p.x + p.item.w, p.y + p.item.h],
          texture: project.primaryTextureId,
        };
      }
      project.uvCursor = { x, y, shelfHeight: rowH };
      return;
    }

    if (atlasW <= atlasH) atlasW *= 2;
    else atlasH *= 2;
  }
}

/**
 * Detects any overlapping UV face rectangles sharing the same texture.
 */
export function findUVOverlaps(project: ProjectData): UVOverlap[] {
  const overlaps: UVOverlap[] = [];
  const entries: Array<{ el: string; face: FaceName; tex: string; rect: PlacedRect }> = [];

  for (const el of project.elements) {
    for (const face of FACE_NAMES) {
      const f = el.faces[face];
      if (!f) continue;
      const x0 = Math.min(f.uv[0], f.uv[2]);
      const y0 = Math.min(f.uv[1], f.uv[3]);
      const x1 = Math.max(f.uv[0], f.uv[2]);
      const y1 = Math.max(f.uv[1], f.uv[3]);
      entries.push({
        el: el.name,
        face,
        tex: f.texture ?? project.primaryTextureId,
        rect: { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) },
      });
    }
  }

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      if (a.tex !== b.tex) continue;
      if (a.rect.w <= 0 || a.rect.h <= 0 || b.rect.w <= 0 || b.rect.h <= 0) continue;
      if (rectsOverlap(a.rect, b.rect)) {
        const ox0 = Math.max(a.rect.x, b.rect.x);
        const oy0 = Math.max(a.rect.y, b.rect.y);
        const ox1 = Math.min(a.rect.x + a.rect.w, b.rect.x + b.rect.w);
        const oy1 = Math.min(a.rect.y + a.rect.h, b.rect.y + b.rect.h);
        overlaps.push({
          aElement: a.el,
          aFace: a.face,
          bElement: b.el,
          bFace: b.face,
          rect: [ox0, oy0, ox1, oy1],
        });
      }
    }
  }

  return overlaps;
}
