import { PNG } from 'pngjs';

export type RGBA = [number, number, number, number];

export function parseHexColor(hex: string): RGBA {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return [r, g, b, 255];
  }
  if (/^[0-9a-fA-F]{4}$/.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    const a = parseInt(cleaned[3] + cleaned[3], 16);
    return [r, g, b, a];
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return [r, g, b, 255];
  }
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    const a = parseInt(cleaned.slice(6, 8), 16);
    return [r, g, b, a];
  }
  throw new Error(`Invalid hex color "${hex}". Use #RGB, #RGBA, #RRGGBB, or #RRGGBBAA.`);
}

export function rgbaToHex(c: RGBA): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return c[3] === 255 ? `#${h(c[0])}${h(c[1])}${h(c[2])}` : `#${h(c[0])}${h(c[1])}${h(c[2])}${h(c[3])}`;
}

export function adjustBrightness(c: RGBA, delta: number): RGBA {
  return [
    Math.max(0, Math.min(255, Math.round(c[0] + delta))),
    Math.max(0, Math.min(255, Math.round(c[1] + delta))),
    Math.max(0, Math.min(255, Math.round(c[2] + delta))),
    c[3],
  ];
}

export function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Pure pixel-buffer canvas with strict nearest-neighbor operations (zero AA).
 */
export class PixelCanvas {
  width: number;
  height: number;
  data: Uint8Array;

  constructor(width: number, height: number, fill?: RGBA) {
    if (width <= 0 || height <= 0) {
      throw new Error(`Invalid PixelCanvas dimensions: ${width}x${height}`);
    }
    this.width = Math.floor(width);
    this.height = Math.floor(height);
    this.data = new Uint8Array(this.width * this.height * 4);
    if (fill) {
      for (let i = 0; i < this.data.length; i += 4) {
        this.data[i] = fill[0];
        this.data[i + 1] = fill[1];
        this.data[i + 2] = fill[2];
        this.data[i + 3] = fill[3];
      }
    }
  }

  static fromPngBase64(base64: string): PixelCanvas {
    const clean = base64.replace(/^data:image\/png;base64,/, '');
    const buffer = Buffer.from(clean, 'base64');
    return PixelCanvas.fromPngBuffer(buffer);
  }

  static fromPngBuffer(buffer: Buffer): PixelCanvas {
    const parsed = PNG.sync.read(buffer);
    const canvas = new PixelCanvas(parsed.width, parsed.height);
    canvas.data.set(parsed.data);
    return canvas;
  }

  toPngBuffer(): Buffer {
    const png = new PNG({ width: this.width, height: this.height });
    png.data.set(this.data);
    return PNG.sync.write(png, {
      colorType: 6,
      deflateLevel: 9,
      deflateStrategy: 3,
      filterType: 1,
    });
  }

  toPngBase64(): string {
    return this.toPngBuffer().toString('base64');
  }

  /**
   * Expands canvas dimensions while preserving all existing pixels anchored at (0,0).
   */
  expandPreservingPixels(newWidth: number, newHeight: number): PixelCanvas {
    const w = Math.max(this.width, Math.floor(newWidth));
    const h = Math.max(this.height, Math.floor(newHeight));
    if (w === this.width && h === this.height) return this;
    const next = new PixelCanvas(w, h);
    for (let y = 0; y < this.height; y++) {
      const srcOffset = y * this.width * 4;
      const dstOffset = y * w * 4;
      next.data.set(this.data.subarray(srcOffset, srcOffset + this.width * 4), dstOffset);
    }
    return next;
  }

  /**
   * Strict nearest-neighbor resize (zero bilinear/blurry anti-aliasing).
   */
  resizeNearest(targetWidth: number, targetHeight: number): PixelCanvas {
    const tw = Math.max(1, Math.floor(targetWidth));
    const th = Math.max(1, Math.floor(targetHeight));
    const out = new PixelCanvas(tw, th);
    for (let y = 0; y < th; y++) {
      const sy = Math.min(this.height - 1, Math.floor((y / th) * this.height));
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(this.width - 1, Math.floor((x / tw) * this.width));
        const si = (sy * this.width + sx) * 4;
        const di = (y * tw + x) * 4;
        out.data[di] = this.data[si];
        out.data[di + 1] = this.data[si + 1];
        out.data[di + 2] = this.data[si + 2];
        out.data[di + 3] = this.data[si + 3];
      }
    }
    return out;
  }

  /**
   * Quantizes colors to a compact crisp palette (median-cut / uniform bucket).
   */
  quantizePalette(maxColors = 32): void {
    const clamped = Math.max(2, Math.min(256, Math.floor(maxColors)));
    const levels = Math.max(2, Math.round(Math.cbrt(clamped)));
    const step = 255 / (levels - 1);
    for (let i = 0; i < this.data.length; i += 4) {
      if (this.data[i + 3] < 128) {
        this.data[i + 3] = 0;
        continue;
      }
      this.data[i] = Math.round(Math.round(this.data[i] / step) * step);
      this.data[i + 1] = Math.round(Math.round(this.data[i + 1] / step) * step);
      this.data[i + 2] = Math.round(Math.round(this.data[i + 2] / step) * step);
      this.data[i + 3] = 255;
    }
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  getPixel(x: number, y: number): RGBA {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return [0, 0, 0, 0];
    const i = (iy * this.width + ix) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  setPixel(x: number, y: number, color: RGBA): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return;
    const i = (iy * this.width + ix) * 4;
    if (color[3] === 255 || color[3] === 0) {
      this.data[i] = color[0];
      this.data[i + 1] = color[1];
      this.data[i + 2] = color[2];
      this.data[i + 3] = color[3];
    } else {
      const a = color[3] / 255;
      const da = this.data[i + 3] / 255;
      const outA = a + da * (1 - a);
      if (outA <= 0) return;
      this.data[i] = Math.round((color[0] * a + this.data[i] * da * (1 - a)) / outA);
      this.data[i + 1] = Math.round((color[1] * a + this.data[i + 1] * da * (1 - a)) / outA);
      this.data[i + 2] = Math.round((color[2] * a + this.data[i + 2] * da * (1 - a)) / outA);
      this.data[i + 3] = Math.round(outA * 255);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGBA): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.setPixel(px, py, color);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, color: RGBA): void {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.floor(x + w) - 1;
    const y1 = Math.floor(y + h) - 1;
    if (x1 < x0 || y1 < y0) return;
    this.drawLine(x0, y0, x1, y0, color);
    this.drawLine(x0, y1, x1, y1, color);
    this.drawLine(x0, y0, x0, y1, color);
    this.drawLine(x1, y0, x1, y1, color);
  }

  /**
   * Bresenham integer line drawing (crisp pixel art, zero AA).
   */
  drawLine(x0: number, y0: number, x1: number, y1: number, color: RGBA): void {
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    const tx = Math.floor(x1);
    const ty = Math.floor(y1);
    const dx = Math.abs(tx - cx);
    const dy = -Math.abs(ty - cy);
    const sx = cx < tx ? 1 : -1;
    const sy = cy < ty ? 1 : -1;
    let err = dx + dy;

    while (true) {
      this.setPixel(cx, cy, color);
      if (cx === tx && cy === ty) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        cx += sx;
      }
      if (e2 <= dx) {
        err += dx;
        cy += sy;
      }
    }
  }

  /**
   * BFS flood fill with exact RGBA matching (or bounded rect region).
   */
  floodFill(startX: number, startY: number, fillColor: RGBA): number {
    const sx = Math.floor(startX);
    const sy = Math.floor(startY);
    if (!this.inBounds(sx, sy)) return 0;
    const target = this.getPixel(sx, sy);
    if (
      target[0] === fillColor[0] &&
      target[1] === fillColor[1] &&
      target[2] === fillColor[2] &&
      target[3] === fillColor[3]
    ) {
      return 0;
    }

    const queue: Array<[number, number]> = [[sx, sy]];
    let filled = 0;
    while (queue.length > 0) {
      const [cx, cy] = queue.pop()!;
      if (!this.inBounds(cx, cy)) continue;
      const cur = this.getPixel(cx, cy);
      if (
        cur[0] !== target[0] ||
        cur[1] !== target[1] ||
        cur[2] !== target[2] ||
        cur[3] !== target[3]
      ) {
        continue;
      }
      this.setPixel(cx, cy, fillColor);
      filled++;
      queue.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return filled;
  }

  /**
   * Deterministic pixel-art noise shading inside a rectangle.
   */
  noiseShadeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    baseColor: RGBA | null,
    intensity = 18,
    seed = 42,
    bevel = false,
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    const rw = Math.max(1, x1 - x0);
    const rh = Math.max(1, y1 - y0);

    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const src = baseColor ?? this.getPixel(px, py);
        if (src[3] === 0 && !baseColor) continue;
        const rawN = (hash2D(px, py, seed) - 0.5) * 2 * intensity;
        // Quantize tonal shift into crisp 3-step voxel bands for authentic pixel art & tiny PNG size.
        const n = Math.round(rawN / 10) * 10;
        let edgeBias = 0;
        if (bevel && rw >= 3 && rh >= 3) {
          if (py === y0 || px === x0) edgeBias += Math.round((intensity * 0.6) / 6) * 6;
          if (py === y1 - 1 || px === x1 - 1) edgeBias -= Math.round((intensity * 0.7) / 6) * 6;
        }
        this.setPixel(px, py, adjustBrightness(src, n + edgeBias));
      }
    }
  }

  /**
   * Samples a pixel using nearest-neighbor UV coordinates in pixel space [0..width, 0..height].
   */
  sampleNearestPixel(u: number, v: number): RGBA {
    const px = Math.max(0, Math.min(this.width - 1, Math.floor(u)));
    const py = Math.max(0, Math.min(this.height - 1, Math.floor(v)));
    return this.getPixel(px, py);
  }
}
