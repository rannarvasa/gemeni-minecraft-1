import { createHash } from 'node:crypto';
import type { CuboidElement, Vec3 } from '../types/project.ts';

export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export type Mat4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

export const DEG_TO_RAD = Math.PI / 180;

export function deterministicUuid(seed: string): string {
  const hash = createHash('sha256').update(seed).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scaleVec3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function normalizeVec3(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len < 1e-8) return [0, 0, 1];
  return [a[0] / len, a[1] / len, a[2] / len];
}

/**
 * Euler rotation matrix matching Blockbench XYZ rotation (applied Z * Y * X).
 */
export function eulerDegToMat3(rot: Vec3): Mat3 {
  const rx = rot[0] * DEG_TO_RAD;
  const ry = rot[1] * DEG_TO_RAD;
  const rz = rot[2] * DEG_TO_RAD;

  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  // R = Rz * Ry * Rx
  return [
    cy * cz, cz * sx * sy - cx * sz, cx * cz * sy + sx * sz,
    cy * sz, cx * cz + sx * sy * sz, cx * sy * sz - cz * sx,
    -sy,     cy * sx,                cx * cy,
  ];
}

export function transformVec3ByMat3(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],

    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],

    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

/**
 * Rotate a point around an origin pivot by Euler degrees (Blockbench XYZ).
 */
export function rotatePointAroundPivot(point: Vec3, origin: Vec3, rotDeg: Vec3): Vec3 {
  if (rotDeg[0] === 0 && rotDeg[1] === 0 && rotDeg[2] === 0) {
    return [point[0], point[1], point[2]];
  }
  const m = eulerDegToMat3(rotDeg);
  const rel = subVec3(point, origin);
  const rotated = transformVec3ByMat3(m, rel);
  return addVec3(rotated, origin);
}

/**
 * Convert Euler degrees (XYZ intrinsic / ZYX extrinsic, matching Blockbench)
 * to a unit quaternion [x, y, z, w] for glTF 2.0 nodes.
 */
export function eulerDegToQuaternion(rotDeg: Vec3): [number, number, number, number] {
  const rx = (rotDeg[0] * DEG_TO_RAD) / 2;
  const ry = (rotDeg[1] * DEG_TO_RAD) / 2;
  const rz = (rotDeg[2] * DEG_TO_RAD) / 2;

  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  // q = qz * qy * qx
  const w = cz * cy * cx + sz * sy * sx;
  const x = cz * cy * sx - sz * sy * cx;
  const y = cz * sy * cx + sz * cy * sx;
  const z = sz * cy * cx - cz * sy * sx;

  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

export interface FaceQuadCorners {
  /** Ordered CCW when viewed from outside the face: TL, TR, BR, BL for UV mapping. */
  corners: [Vec3, Vec3, Vec3, Vec3];
  normal: Vec3;
}

/**
 * Returns the 6 face quads for an inflated cuboid in its local (unrotated) space.
 * Face winding is CCW looking from outside each face, and vertex order matches
 * [top-left, top-right, bottom-right, bottom-left] UV coordinates.
 *
 * Character forward convention: +Z (south face is front face).
 */
export function getCuboidLocalFaces(el: CuboidElement): Record<'north' | 'east' | 'south' | 'west' | 'up' | 'down', FaceQuadCorners> {
  const inf = el.inflate ?? 0;
  const x0 = Math.min(el.from[0], el.to[0]) - inf;
  const y0 = Math.min(el.from[1], el.to[1]) - inf;
  const z0 = Math.min(el.from[2], el.to[2]) - inf;
  const x1 = Math.max(el.from[0], el.to[0]) + inf;
  const y1 = Math.max(el.from[1], el.to[1]) + inf;
  const z1 = Math.max(el.from[2], el.to[2]) + inf;

  return {
    // +Z (front face when character faces +Z)
    south: {
      corners: [
        [x0, y1, z1], // TL
        [x1, y1, z1], // TR
        [x1, y0, z1], // BR
        [x0, y0, z1], // BL
      ],
      normal: [0, 0, 1],
    },
    // -Z (back face)
    north: {
      corners: [
        [x1, y1, z0], // TL
        [x0, y1, z0], // TR
        [x0, y0, z0], // BR
        [x1, y0, z0], // BL
      ],
      normal: [0, 0, -1],
    },
    // +X (viewer's right from +Z)
    east: {
      corners: [
        [x1, y1, z1], // TL
        [x1, y1, z0], // TR
        [x1, y0, z0], // BR
        [x1, y0, z1], // BL
      ],
      normal: [1, 0, 0],
    },
    // -X (viewer's left from +Z)
    west: {
      corners: [
        [x0, y1, z0], // TL
        [x0, y1, z1], // TR
        [x0, y0, z1], // BR
        [x0, y0, z0], // BL
      ],
      normal: [-1, 0, 0],
    },
    // +Y (top)
    up: {
      corners: [
        [x0, y1, z0], // TL
        [x1, y1, z0], // TR
        [x1, y1, z1], // BR
        [x0, y1, z1], // BL
      ],
      normal: [0, 1, 0],
    },
    // -Y (bottom)
    down: {
      corners: [
        [x0, y0, z1], // TL
        [x1, y0, z1], // TR
        [x1, y0, z0], // BR
        [x0, y0, z0], // BL
      ],
      normal: [0, -1, 0],
    },
  };
}

export function getCuboidWorldBoundingBox(elements: CuboidElement[]): {
  min: Vec3;
  max: Vec3;
  size: Vec3;
} {
  if (elements.length === 0) {
    return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
  }
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const el of elements) {
    const inf = el.inflate ?? 0;
    const xs = [Math.min(el.from[0], el.to[0]) - inf, Math.max(el.from[0], el.to[0]) + inf];
    const ys = [Math.min(el.from[1], el.to[1]) - inf, Math.max(el.from[1], el.to[1]) + inf];
    const zs = [Math.min(el.from[2], el.to[2]) - inf, Math.max(el.from[2], el.to[2]) + inf];
    for (const x of xs) {
      for (const y of ys) {
        for (const z of zs) {
          const p = rotatePointAroundPivot([x, y, z], el.origin, el.rotation);
          min[0] = Math.min(min[0], p[0]);
          min[1] = Math.min(min[1], p[1]);
          min[2] = Math.min(min[2], p[2]);
          max[0] = Math.max(max[0], p[0]);
          max[1] = Math.max(max[1], p[1]);
          max[2] = Math.max(max[2], p[2]);
        }
      }
    }
  }
  return {
    min: [round4(min[0]), round4(min[1]), round4(min[2])],
    max: [round4(max[0]), round4(max[1]), round4(max[2])],
    size: [round4(max[0] - min[0]), round4(max[1] - min[1]), round4(max[2] - min[2])],
  };
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeCuboidDimensions(el: Pick<CuboidElement, 'from' | 'to'>): Vec3 {
  return [
    Math.abs(el.to[0] - el.from[0]),
    Math.abs(el.to[1] - el.from[1]),
    Math.abs(el.to[2] - el.from[2]),
  ];
}
