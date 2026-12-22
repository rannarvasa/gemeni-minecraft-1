export type Vec3 = [number, number, number];

export type FaceName = 'north' | 'east' | 'south' | 'west' | 'up' | 'down';

export const FACE_NAMES: readonly FaceName[] = [
  'north',
  'east',
  'south',
  'west',
  'up',
  'down',
] as const;

export interface FaceUV {
  /** Pixel rectangle [u1, v1, u2, v2] in atlas pixel coordinates (top-left origin). */
  uv: [number, number, number, number];
  /** Optional UV rotation in degrees (0, 90, 180, 270). */
  rotation?: 0 | 90 | 180 | 270;
  /** Index/id of the texture bound to this face. */
  texture?: string;
}

export interface CuboidFaces {
  north: FaceUV;
  east: FaceUV;
  south: FaceUV;
  west: FaceUV;
  up: FaceUV;
  down: FaceUV;
}

export interface CuboidElement {
  uuid: string;
  name: string;
  type: 'cube';
  /** Parent BoneGroup uuid. */
  parentGroupId: string;
  /** Blockbench coordinates [x, y, z] where 16 units = 1 block. */
  from: Vec3;
  to: Vec3;
  /** Rotation origin / pivot in Blockbench world space. */
  origin: Vec3;
  /** Euler XYZ rotation in degrees. */
  rotation: Vec3;
  /** Optional slight expansion/inflation (useful for outer clothing layers). */
  inflate?: number;
  /** Color index (Blockbench outliner tint 0-7). */
  color?: number;
  /** Visibility flag. */
  visibility?: boolean;
  /** Explicit per-face pixel UVs. */
  faces: CuboidFaces;
  /** Material hint used by procedural painters. */
  materialTag?: string;
  /** Whether UV coordinates were manually specified vs auto-packed. */
  uvMode?: 'box' | 'per_face';
}

export interface BoneGroup {
  uuid: string;
  name: string;
  /** Parent BoneGroup uuid (null only for root). */
  parentId: string | null;
  /** Joint pivot point in Blockbench world space. */
  origin: Vec3;
  /** Default Euler XYZ rotation in degrees. */
  rotation: Vec3;
  /** Figura ParentType marker when applicable (e.g. Head, Body, RightArm, etc.). */
  parentType?: string;
  /** Optional attachment socket tag for standalone props/objects. */
  socket?: string;
  /** Color index in Blockbench outliner. */
  color?: number;
  /** Visibility flag. */
  visibility?: boolean;
  /** Outliner expanded state. */
  isOpen?: boolean;
}

export interface TextureAsset {
  id: string;
  uuid: string;
  name: string;
  width: number;
  height: number;
  /** Base64-encoded PNG bytes (without data URI prefix). */
  pngBase64: string;
  /** Nearest-neighbor enforced for pixel-art crispness. */
  filter: 'nearest';
  particle?: boolean;
}

export type StylePreset = 'steampunk' | 'medieval' | 'sci-fi' | 'blank';
export type ResolutionOption = 32 | 64 | 128;
export type ObjectCategory =
  | 'prop'
  | 'weapon'
  | 'furniture'
  | 'creature'
  | 'architecture'
  | 'custom';
export type PivotMode = 'bottom_center' | 'center' | 'handle';
export type AssetKind = 'character' | 'object';

export interface CharacterLayerFlags {
  jacket: boolean;
  hatOrGoggles: boolean;
  boots: boolean;
  belt: boolean;
  backpack: boolean;
}

export interface AttachmentSocketMeta {
  name: string;
  bone: string;
  position: Vec3;
  rotation: Vec3;
}

export interface ProjectMeta {
  projectName: string;
  kind: AssetKind;
  stylePreset?: StylePreset;
  category?: ObjectCategory;
  pivotMode?: PivotMode;
  boundingSize?: { x: number; y: number; z: number };
  pixelDensity: ResolutionOption;
  createdAt: string;
  updatedAt: string;
  revision: number;
  description?: string;
  attachmentSockets: AttachmentSocketMeta[];
  layers?: CharacterLayerFlags;
}

export interface ProjectData {
  meta: ProjectMeta;
  resolution: { width: number; height: number };
  groups: BoneGroup[];
  elements: CuboidElement[];
  textures: TextureAsset[];
  primaryTextureId: string;
  /** Next free UV cursor state for incremental box/face packing. */
  uvCursor?: {
    x: number;
    y: number;
    shelfHeight: number;
  };
}

export interface ProjectSnapshot {
  revision: number;
  timestamp: string;
  note: string;
  data: ProjectData;
}

export interface ProjectStats {
  groupCount: number;
  cuboidCount: number;
  triangleCount: number;
  vertexCount: number;
  textureWidth: number;
  textureHeight: number;
  estimatedBbmodelBytes: number;
  estimatedBbmodelGzipBytes: number;
  boundingBox: {
    min: Vec3;
    max: Vec3;
    size: Vec3;
  };
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  node?: string;
  suggestion: string;
}

export interface ValidationReport {
  projectName: string;
  target: 'figura' | 'animation_studio' | 'both';
  valid: boolean;
  errorCount: number;
  warningCount: number;
  stats: ProjectStats;
  issues: ValidationIssue[];
}

export const RESERVED_HUMANOID_BONES = [
  'root',
  'Head',
  'Body',
  'RightArm',
  'LeftArm',
  'RightLeg',
  'LeftLeg',
  'RightItemPivot',
  'LeftItemPivot',
] as const;

export type ReservedHumanoidBone = (typeof RESERVED_HUMANOID_BONES)[number];
