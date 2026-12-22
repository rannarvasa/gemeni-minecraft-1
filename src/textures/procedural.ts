import {
  FACE_NAMES,
  type CuboidElement,
  type ProjectData,
  type StylePreset,
} from '../types/project.ts';
import {
  PixelCanvas,
  adjustBrightness,
  parseHexColor,
  type RGBA,
} from './pixelCanvas.ts';

interface MaterialSwatch {
  base: string;
  accent?: string;
  trim?: string;
  noise: number;
  bevel?: boolean;
}

const MATERIAL_PALETTES: Record<string, MaterialSwatch> = {
  // Character basics
  skin_head: { base: '#e0b08a', accent: '#c9926b', trim: '#523421', noise: 10, bevel: false },
  shirt_torso: { base: '#d9cbb3', accent: '#bfa88a', trim: '#8a6c4c', noise: 10, bevel: true },
  vest_outer: { base: '#4f3527', accent: '#3c261b', trim: '#d6a244', noise: 14, bevel: true },
  sleeve_arm: { base: '#c9b89c', accent: '#ad9978', trim: '#634330', noise: 10, bevel: true },
  trousers_leg: { base: '#3e4452', accent: '#2f3542', trim: '#5b6273', noise: 12, bevel: true },
  boot_leather: { base: '#3a2417', accent: '#24150d', trim: '#8a6239', noise: 14, bevel: true },
  cuff_trim: { base: '#593924', accent: '#3d2415', trim: '#c7933e', noise: 12, bevel: true },
  leather_dark: { base: '#472c1d', accent: '#2e1b11', trim: '#70492e', noise: 14, bevel: true },
  leather_trim: { base: '#6e4527', accent: '#4d2f1a', trim: '#d49d3b', noise: 12, bevel: true },
  leather_apron: { base: '#784826', accent: '#59341a', trim: '#c9973e', noise: 16, bevel: true },
  cap_fabric: { base: '#332e2c', accent: '#221e1c', trim: '#635344', noise: 14, bevel: true },

  // Metals & emissive details
  brass_metal: { base: '#d4a13c', accent: '#9e6f20', trim: '#f2d06b', noise: 16, bevel: true },
  copper_metal: { base: '#b8683c', accent: '#824423', trim: '#e08e5c', noise: 16, bevel: true },
  steel_metal: { base: '#7c8794', accent: '#515a66', trim: '#bcc7d4', noise: 16, bevel: true },
  iron_dark: { base: '#434a54', accent: '#2a2f36', trim: '#6b7480', noise: 15, bevel: true },
  metal_accent: { base: '#9e702e', accent: '#6b4717', trim: '#e0b455', noise: 14, bevel: true },

  // Organics & glass
  wood_handle: { base: '#7d502e', accent: '#59371e', trim: '#a36e42', noise: 15, bevel: true },
  glass_cyan: { base: '#4cc9d9', accent: '#247f94', trim: '#b8f7ff', noise: 8, bevel: true },
  glass_amber: { base: '#f0a630', accent: '#b86512', trim: '#ffe68f', noise: 10, bevel: true },
  glass_emerald: { base: '#42d180', accent: '#1e7d47', trim: '#b3ffd2', noise: 10, bevel: true },
  cork_stop: { base: '#b58e62', accent: '#87633d', trim: '#cfa97c', noise: 14, bevel: true },
  armor_slate: { base: '#4a5568', accent: '#2d3748', trim: '#63b3ed', noise: 12, bevel: true },
  neutral_stone: { base: '#8c8f94', accent: '#63666b', trim: '#b0b3b8', noise: 15, bevel: true },
  beard_brown: { base: '#593520', accent: '#3d2213', trim: '#7a4d30', noise: 14, bevel: false },
};

const PRESET_OVERRIDES: Record<StylePreset, Record<string, MaterialSwatch>> = {
  steampunk: {},
  medieval: {
    vest_outer: { base: '#7d2a2a', accent: '#541818', trim: '#d4a13c', noise: 14, bevel: true },
    shirt_torso: { base: '#a6a095', accent: '#7c776e', trim: '#c7c2b6', noise: 16, bevel: true },
    sleeve_arm: { base: '#7d2a2a', accent: '#591b1b', trim: '#c7993c', noise: 12, bevel: true },
    metal_accent: { base: '#8591a0', accent: '#545f6e', trim: '#c4cfdc', noise: 16, bevel: true },
  },
  'sci-fi': {
    vest_outer: { base: '#2b3445', accent: '#1a202c', trim: '#38bdf8', noise: 10, bevel: true },
    shirt_torso: { base: '#475569', accent: '#334155', trim: '#38bdf8', noise: 8, bevel: true },
    sleeve_arm: { base: '#334155', accent: '#1e293b', trim: '#38bdf8', noise: 10, bevel: true },
    trousers_leg: { base: '#1e293b', accent: '#0f172a', trim: '#38bdf8', noise: 10, bevel: true },
    boot_leather: { base: '#1e293b', accent: '#0f172a', trim: '#94a3b8', noise: 12, bevel: true },
    metal_accent: { base: '#64748b', accent: '#334155', trim: '#38bdf8', noise: 12, bevel: true },
    brass_metal: { base: '#38bdf8', accent: '#0284c7', trim: '#bae6fd', noise: 10, bevel: true },
  },
  blank: {
    skin_head: { base: '#cbd5e1', accent: '#94a3b8', noise: 4, bevel: true },
    shirt_torso: { base: '#e2e8f0', accent: '#cbd5e1', noise: 4, bevel: true },
    vest_outer: { base: '#cbd5e1', accent: '#94a3b8', noise: 4, bevel: true },
    sleeve_arm: { base: '#e2e8f0', accent: '#cbd5e1', noise: 4, bevel: true },
    trousers_leg: { base: '#94a3b8', accent: '#64748b', noise: 4, bevel: true },
  },
};

function getSwatch(tag: string, preset: StylePreset = 'steampunk'): MaterialSwatch {
  return (
    PRESET_OVERRIDES[preset]?.[tag] ??
    MATERIAL_PALETTES[tag] ??
    MATERIAL_PALETTES.neutral_stone
  );
}

function getCanvas(project: ProjectData): { tex: ProjectData['textures'][number]; canvas: PixelCanvas } {
  const tex =
    project.textures.find((t) => t.id === project.primaryTextureId) ?? project.textures[0];
  if (!tex) {
    throw new Error(`Project "${project.meta.projectName}" has no textures.`);
  }
  return { tex, canvas: PixelCanvas.fromPngBase64(tex.pngBase64) };
}

function saveCanvas(tex: ProjectData['textures'][number], canvas: PixelCanvas): void {
  tex.width = canvas.width;
  tex.height = canvas.height;
  tex.pngBase64 = canvas.toPngBase64();
}

/**
 * Paints a single cuboid's UV islands using crisp pixel-art shading and face details.
 */
function paintCuboidOnCanvas(
  canvas: PixelCanvas,
  el: CuboidElement,
  tag: string,
  preset: StylePreset,
): void {
  const swatch = getSwatch(tag, preset);
  const base = parseHexColor(swatch.base);
  const accent = swatch.accent ? parseHexColor(swatch.accent) : adjustBrightness(base, -28);
  const trim = swatch.trim ? parseHexColor(swatch.trim) : adjustBrightness(base, 32);

  for (let fi = 0; fi < FACE_NAMES.length; fi++) {
    const face = FACE_NAMES[fi];
    const uv = el.faces[face]?.uv;
    if (!uv) continue;
    const x0 = Math.floor(Math.min(uv[0], uv[2]));
    const y0 = Math.floor(Math.min(uv[1], uv[3]));
    const w = Math.max(1, Math.ceil(Math.max(uv[0], uv[2])) - x0);
    const h = Math.max(1, Math.ceil(Math.max(uv[1], uv[3])) - y0);

    // Subtle directional shading baked into texture for rich voxel readability.
    const dirBias = face === 'up' ? 14 : face === 'down' ? -22 : face === 'north' ? -10 : face === 'south' ? 6 : 0;
    const faceBase = adjustBrightness(base, dirBias);
    const seed = el.name.length * 97 + fi * 31 + x0 * 7 + y0 * 13;

    canvas.noiseShadeRect(x0, y0, w, h, faceBase, swatch.noise, seed, Boolean(swatch.bevel));

    // Character-specific crisp pixel details!
    if (el.name === 'HeadCore' && preset !== 'blank') {
      const hairColor = parseHexColor(preset === 'sci-fi' ? '#2c3e50' : '#4a2e1d');
      const hairHi = adjustBrightness(hairColor, 22);
      if (face === 'up' || face === 'north' || face === 'east' || face === 'west') {
        const coverH = face === 'up' ? h : face === 'north' ? Math.max(2, Math.round(h * 0.7)) : Math.max(2, Math.round(h * 0.35));
        canvas.noiseShadeRect(x0, y0, w, coverH, hairColor, 14, seed + 5, false);
        canvas.drawLine(x0, y0 + 1, x0 + w - 1, y0 + 1, hairHi);
      }
      if (face === 'south') {
        // Fringe hair at top
        const fringeH = Math.max(1, Math.round(h * 0.22));
        canvas.noiseShadeRect(x0, y0, w, fringeH, hairColor, 10, seed + 9, false);
        // Eyes
        const eyeY = y0 + Math.round(h * 0.45);
        const eyeW = Math.max(2, Math.round(w * 0.18));
        const eyeH = Math.max(2, Math.round(h * 0.16));
        const leftEyeX = x0 + Math.round(w * 0.18);
        const rightEyeX = x0 + Math.round(w * 0.82) - eyeW;
        const white: RGBA = [242, 244, 248, 255];
        const iris: RGBA = preset === 'sci-fi' ? [56, 189, 248, 255] : [64, 118, 128, 255];
        const pupil: RGBA = [26, 28, 36, 255];
        canvas.fillRect(leftEyeX, eyeY, eyeW, eyeH, white);
        canvas.fillRect(rightEyeX, eyeY, eyeW, eyeH, white);
        const pxW = Math.max(1, Math.round(eyeW * 0.55));
        canvas.fillRect(leftEyeX + eyeW - pxW, eyeY, pxW, eyeH, iris);
        canvas.fillRect(rightEyeX, eyeY, pxW, eyeH, iris);
        canvas.setPixel(leftEyeX + eyeW - 1, eyeY + Math.floor(eyeH / 2), pupil);
        canvas.setPixel(rightEyeX, eyeY + Math.floor(eyeH / 2), pupil);
        // Eyebrows
        canvas.fillRect(leftEyeX - 1, eyeY - 2, eyeW + 1, 1, accent);
        canvas.fillRect(rightEyeX, eyeY - 2, eyeW + 1, 1, accent);
        // Nose shadow
        const midX = x0 + Math.floor(w / 2);
        canvas.fillRect(midX - 1, eyeY + eyeH, 2, Math.max(1, Math.round(h * 0.1)), adjustBrightness(base, -24));
        // Mouth / Steampunk mustache
        if (preset === 'steampunk') {
          const stY = y0 + Math.round(h * 0.72);
          canvas.fillRect(x0 + Math.round(w * 0.22), stY, Math.round(w * 0.56), Math.max(2, Math.round(h * 0.14)), hairColor);
          canvas.fillRect(x0 + Math.round(w * 0.16), stY + 1, Math.max(2, Math.round(w * 0.12)), 2, hairColor);
          canvas.fillRect(x0 + Math.round(w * 0.72), stY + 1, Math.max(2, Math.round(w * 0.12)), 2, hairColor);
        } else {
          canvas.fillRect(midX - 2, y0 + Math.round(h * 0.76), 4, 1, adjustBrightness(base, -42));
        }
      }
    } else if (tag === 'vest_outer' && face === 'south' && preset !== 'blank') {
      // Open V-neck cream shirt underneath + brass buttons
      const cx = x0 + Math.floor(w / 2);
      const shirtColor = parseHexColor(getSwatch('shirt_torso', preset).base);
      const collarW = Math.max(2, Math.round(w * 0.28));
      canvas.fillRect(cx - Math.floor(collarW / 2), y0, collarW, Math.round(h * 0.36), shirtColor);
      // Center seam + brass buttons
      canvas.drawLine(cx, y0 + Math.round(h * 0.36), cx, y0 + h - 1, accent);
      for (let b = 0; b < 3; b++) {
        const by = y0 + Math.round(h * (0.45 + b * 0.18));
        canvas.fillRect(cx - 2, by, 2, 2, trim);
        canvas.fillRect(cx + 1, by, 2, 2, trim);
      }
    } else if (tag === 'leather_apron' && face === 'south') {
      // Cross-stitching & brass rivets on apron pocket
      const pocketY = y0 + Math.round(h * 0.45);
      const pocketW = Math.max(4, Math.round(w * 0.65));
      const pocketH = Math.max(3, Math.round(h * 0.35));
      const px = x0 + Math.floor((w - pocketW) / 2);
      canvas.fillRect(px, pocketY, pocketW, pocketH, accent);
      canvas.strokeRect(px, pocketY, pocketW, pocketH, trim);
      canvas.setPixel(px + 1, pocketY + 1, trim);
      canvas.setPixel(px + pocketW - 2, pocketY + 1, trim);
    } else if (tag.startsWith('glass_')) {
      // Crisp specular diagonal pixel glint on glass lenses & potions!
      canvas.strokeRect(x0, y0, w, h, accent);
      if (w >= 3 && h >= 3) {
        canvas.drawLine(x0 + 1, y0 + 1, x0 + Math.min(w - 2, 2), y0 + 1, trim);
        canvas.setPixel(x0 + 1, y0 + 2, trim);
        canvas.setPixel(x0 + w - 2, y0 + h - 2, adjustBrightness(trim, -20));
      }
    } else if (tag === 'brass_metal' || tag === 'copper_metal' || tag === 'steel_metal') {
      // Crisp corner rivets for metallic armor, goggles, hammer head, gauges
      if (w >= 5 && h >= 5) {
        canvas.setPixel(x0 + 1, y0 + 1, trim);
        canvas.setPixel(x0 + w - 2, y0 + 1, accent);
        canvas.setPixel(x0 + 1, y0 + h - 2, accent);
        canvas.setPixel(x0 + w - 2, y0 + h - 2, accent);
      }
    } else if (tag === 'boot_leather' && face === 'south' && h >= 4) {
      // Boot strap + brass buckle
      const strapY = y0 + Math.round(h * 0.3);
      canvas.fillRect(x0, strapY, w, 2, accent);
      canvas.fillRect(x0 + Math.floor(w / 2) - 1, strapY, 2, 2, trim);
    }
  }
}

export function paintCuboidMaterial(
  project: ProjectData,
  el: CuboidElement,
  materialTag: string,
): void {
  const { tex, canvas } = getCanvas(project);
  const preset = project.meta.stylePreset ?? 'steampunk';
  paintCuboidOnCanvas(canvas, el, materialTag, preset);
  saveCanvas(tex, canvas);
}

export function paintProceduralProject(
  project: ProjectData,
  stylePreset: StylePreset = 'steampunk',
  materialOverrides?: Record<string, string>,
): { paintedElements: number; textureId: string } {
  const { tex, canvas } = getCanvas(project);
  let count = 0;
  for (const el of project.elements) {
    const tag = materialOverrides?.[el.name] ?? el.materialTag ?? 'neutral_stone';
    paintCuboidOnCanvas(canvas, el, tag, stylePreset);
    count++;
  }
  saveCanvas(tex, canvas);
  return { paintedElements: count, textureId: tex.id };
}
