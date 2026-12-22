import type {
  BoneGroup,
  CharacterLayerFlags,
  CuboidElement,
  ObjectCategory,
  PivotMode,
  ProjectData,
  ResolutionOption,
  StylePreset,
  Vec3,
} from '../types/project.ts';
import { deterministicUuid } from './math.ts';
import { allocateCuboidUVs, repackAllUVs } from './uvPacker.ts';
import { PixelCanvas } from '../textures/pixelCanvas.ts';
import { paintProceduralProject } from '../textures/procedural.ts';

export interface HumanoidRigSpec {
  heightUnits: number;
  unitsPerBlock: number;
  forwardAxis: '+Z';
  bones: Array<{
    name: string;
    parent: string | null;
    origin: Vec3;
    parentType: string;
    box?: { from: Vec3; to: Vec3 };
  }>;
}

/**
 * Authoritative 2-block (32 Blockbench unit) humanoid rig specification.
 * Forward faces +Z (`south` face = front), so RightArm is at -X (viewer's left)
 * and LeftArm is at +X (viewer's right) — matching Blockbench/Figura coordinates.
 */
export const HUMANOID_RIG_SPEC: HumanoidRigSpec = {
  heightUnits: 32,
  unitsPerBlock: 16,
  forwardAxis: '+Z',
  bones: [
    { name: 'root', parent: null, origin: [0, 0, 0], parentType: 'None' },
    {
      name: 'Head',
      parent: 'root',
      origin: [0, 24, 0],
      parentType: 'Head',
      box: { from: [-4, 24, -4], to: [4, 32, 4] },
    },
    {
      name: 'Body',
      parent: 'root',
      origin: [0, 24, 0],
      parentType: 'Body',
      box: { from: [-4, 12, -2], to: [4, 24, 2] },
    },
    {
      name: 'RightArm',
      parent: 'root',
      origin: [-5, 22, 0],
      parentType: 'RightArm',
      box: { from: [-8, 12, -2], to: [-4, 24, 2] },
    },
    {
      name: 'LeftArm',
      parent: 'root',
      origin: [5, 22, 0],
      parentType: 'LeftArm',
      box: { from: [4, 12, -2], to: [8, 24, 2] },
    },
    {
      name: 'RightLeg',
      parent: 'root',
      origin: [-2, 12, 0],
      parentType: 'RightLeg',
      box: { from: [-4, 0, -2], to: [0, 12, 2] },
    },
    {
      name: 'LeftLeg',
      parent: 'root',
      origin: [2, 12, 0],
      parentType: 'LeftLeg',
      box: { from: [0, 0, -2], to: [4, 12, 2] },
    },
    {
      name: 'RightItemPivot',
      parent: 'RightArm',
      origin: [-6, 14, 1.5],
      parentType: 'RightItemPivot',
    },
    {
      name: 'LeftItemPivot',
      parent: 'LeftArm',
      origin: [6, 14, 1.5],
      parentType: 'LeftItemPivot',
    },
  ],
};

function makeEmptyFaces(texId: string): CuboidElement['faces'] {
  return {
    north: { uv: [0, 0, 2, 2], texture: texId },
    east: { uv: [0, 0, 2, 2], texture: texId },
    south: { uv: [0, 0, 2, 2], texture: texId },
    west: { uv: [0, 0, 2, 2], texture: texId },
    up: { uv: [0, 0, 2, 2], texture: texId },
    down: { uv: [0, 0, 2, 2], texture: texId },
  };
}

function addCube(
  project: ProjectData,
  groupName: string,
  name: string,
  from: Vec3,
  to: Vec3,
  materialTag: string,
  options?: { origin?: Vec3; rotation?: Vec3; inflate?: number; color?: number },
): CuboidElement {
  const group = project.groups.find((g) => g.name === groupName);
  if (!group) {
    throw new Error(`Missing bone group "${groupName}" while building cuboid "${name}".`);
  }
  const el: CuboidElement = {
    uuid: deterministicUuid(`${project.meta.projectName}:cube:${groupName}:${name}`),
    name,
    type: 'cube',
    parentGroupId: group.uuid,
    from,
    to,
    origin: options?.origin ?? [...group.origin],
    rotation: options?.rotation ?? [0, 0, 0],
    inflate: options?.inflate ?? 0,
    color: options?.color ?? group.color ?? 0,
    visibility: true,
    faces: makeEmptyFaces(project.primaryTextureId),
    materialTag,
    uvMode: 'per_face',
  };
  project.elements.push(el);
  return el;
}

export function getInitialAtlasSize(resolution: ResolutionOption, kind: 'character' | 'object'): number {
  if (kind === 'character') {
    if (resolution >= 128) return 256;
    if (resolution >= 64) return 256;
    return 128;
  }
  if (resolution >= 128) return 256;
  if (resolution >= 64) return 128;
  return 64;
}

export function createCharacterBaseProject(params: {
  projectName: string;
  stylePreset: StylePreset;
  resolution: ResolutionOption;
  includeLayers: Partial<CharacterLayerFlags>;
}): ProjectData {
  const layers: CharacterLayerFlags = {
    jacket: params.includeLayers.jacket ?? true,
    hatOrGoggles: params.includeLayers.hatOrGoggles ?? true,
    boots: params.includeLayers.boots ?? true,
    belt: params.includeLayers.belt ?? true,
    backpack: params.includeLayers.backpack ?? false,
  };

  const now = new Date().toISOString();
  const atlasSize = getInitialAtlasSize(params.resolution, 'character');
  const texId = '0';
  const blankPng = new PixelCanvas(atlasSize, atlasSize, [0, 0, 0, 0]).toPngBase64();

  const project: ProjectData = {
    meta: {
      projectName: params.projectName,
      kind: 'character',
      stylePreset: params.stylePreset,
      pixelDensity: params.resolution,
      createdAt: now,
      updatedAt: now,
      revision: 1,
      description: `2-block ${params.stylePreset} humanoid rigged for Figura and external animation studios.`,
      attachmentSockets: [
        { name: 'head_top', bone: 'Head', position: [0, 32, 0], rotation: [0, 0, 0] },
        { name: 'back_pack', bone: 'Body', position: [0, 19, -2.5], rotation: [0, 0, 0] },
        { name: 'right_hand', bone: 'RightItemPivot', position: [-6, 14, 1.5], rotation: [0, 0, 0] },
        { name: 'left_hand', bone: 'LeftItemPivot', position: [6, 14, 1.5], rotation: [0, 0, 0] },
      ],
      layers,
    },
    resolution: { width: atlasSize, height: atlasSize },
    groups: [],
    elements: [],
    textures: [
      {
        id: texId,
        uuid: deterministicUuid(`${params.projectName}:tex:primary`),
        name: `${params.projectName}_atlas.png`,
        width: atlasSize,
        height: atlasSize,
        pngBase64: blankPng,
        filter: 'nearest',
        particle: true,
      },
    ],
    primaryTextureId: texId,
    uvCursor: { x: 1, y: 1, shelfHeight: 0 },
  };

  // Build exact case-sensitive skeletal hierarchy.
  const idByName = new Map<string, string>();
  const colorMap: Record<string, number> = {
    root: 0,
    Head: 1,
    Body: 2,
    RightArm: 3,
    LeftArm: 4,
    RightLeg: 5,
    LeftLeg: 6,
    RightItemPivot: 7,
    LeftItemPivot: 7,
  };

  for (const spec of HUMANOID_RIG_SPEC.bones) {
    const uuid = deterministicUuid(`${params.projectName}:group:${spec.name}`);
    idByName.set(spec.name, uuid);
    const group: BoneGroup = {
      uuid,
      name: spec.name,
      parentId: spec.parent ? idByName.get(spec.parent) ?? null : null,
      origin: [...spec.origin],
      rotation: [0, 0, 0],
      parentType: spec.parentType,
      color: colorMap[spec.name] ?? 0,
      visibility: true,
      isOpen: true,
    };
    project.groups.push(group);
  }

  // Core humanoid body cuboids (exact 2-block / 32-unit proportions).
  addCube(project, 'Head', 'HeadCore', [-4, 24, -4], [4, 32, 4], 'skin_head', { color: 1 });
  addCube(project, 'Body', 'TorsoCore', [-4, 12, -2], [4, 24, 2], 'shirt_torso', { color: 2 });
  addCube(project, 'RightArm', 'RightArmCore', [-8, 12, -2], [-4, 24, 2], 'sleeve_arm', { color: 3 });
  addCube(project, 'LeftArm', 'LeftArmCore', [4, 12, -2], [8, 24, 2], 'sleeve_arm', { color: 4 });
  addCube(project, 'RightLeg', 'RightLegCore', [-4, 0, -2], [0, 12, 2], 'trousers_leg', { color: 5 });
  addCube(project, 'LeftLeg', 'LeftLegCore', [0, 0, -2], [4, 12, 2], 'trousers_leg', { color: 6 });

  // Starter layered clothing / armor cuboids based on stylePreset + includeLayers.
  if (layers.jacket) {
    addCube(project, 'Body', 'VestOuter', [-4, 13, -2], [4, 24, 2], 'vest_outer', { inflate: 0.35, color: 2 });
    addCube(project, 'Body', 'CollarTrim', [-3.5, 22.8, -2.5], [3.5, 24.4, 2.5], 'leather_trim', { color: 2 });
    addCube(project, 'RightArm', 'RightCuff', [-8, 13, -2], [-4, 16, 2], 'cuff_trim', { inflate: 0.32, color: 3 });
    addCube(project, 'LeftArm', 'LeftCuff', [4, 13, -2], [8, 16, 2], 'cuff_trim', { inflate: 0.32, color: 4 });
    if (params.stylePreset === 'steampunk' || params.stylePreset === 'sci-fi') {
      addCube(project, 'RightArm', 'RightShoulderPad', [-8.5, 20.5, -2.5], [-3.8, 24.5, 2.5], 'metal_accent', { color: 3 });
      addCube(project, 'LeftArm', 'LeftShoulderPad', [3.8, 20.5, -2.5], [8.5, 24.5, 2.5], 'metal_accent', { color: 4 });
    }
  }

  if (layers.belt) {
    addCube(project, 'Body', 'BeltStrap', [-4.3, 12.2, -2.3], [4.3, 14.2, 2.3], 'leather_dark', { color: 2 });
    addCube(project, 'Body', 'BeltBuckle', [-1.3, 12, 2.15], [1.3, 14.4, 2.9], 'brass_metal', { color: 2 });
  }

  if (layers.boots) {
    addCube(project, 'RightLeg', 'RightBoot', [-4, 0, -2], [0, 5.2, 2], 'boot_leather', { inflate: 0.3, color: 5 });
    addCube(project, 'RightLeg', 'RightBootToe', [-4.1, 0, 1.8], [0.1, 2.4, 3.0], 'boot_leather', { color: 5 });
    addCube(project, 'LeftLeg', 'LeftBoot', [0, 0, -2], [4, 5.2, 2], 'boot_leather', { inflate: 0.3, color: 6 });
    addCube(project, 'LeftLeg', 'LeftBootToe', [-0.1, 0, 1.8], [4.1, 2.4, 3.0], 'boot_leather', { color: 6 });
  }

  if (layers.hatOrGoggles) {
    if (params.stylePreset === 'steampunk') {
      addCube(project, 'Head', 'CapCrown', [-4.3, 31.1, -4.3], [4.3, 33.9, 4.3], 'cap_fabric', { color: 1 });
      addCube(project, 'Head', 'CapBrim', [-4.6, 30.8, -4.6], [4.6, 31.4, 5.5], 'leather_dark', { color: 1 });
      addCube(project, 'Head', 'GoggleStrap', [-4.35, 28.9, -4.35], [4.35, 30.0, 4.25], 'leather_dark', { color: 1 });
      addCube(project, 'Head', 'GoggleFrameRight', [-3.35, 28.2, 4.05], [-0.45, 30.7, 5.15], 'brass_metal', { color: 1 });
      addCube(project, 'Head', 'GoggleLensRight', [-2.85, 28.7, 5.05], [-0.95, 30.2, 5.38], 'glass_cyan', { color: 1 });
      addCube(project, 'Head', 'GoggleFrameLeft', [0.45, 28.2, 4.05], [3.35, 30.7, 5.15], 'brass_metal', { color: 1 });
      addCube(project, 'Head', 'GoggleLensLeft', [0.95, 28.7, 5.05], [2.85, 30.2, 5.38], 'glass_cyan', { color: 1 });
    } else if (params.stylePreset === 'medieval') {
      addCube(project, 'Head', 'HelmShell', [-4.3, 29.4, -4.3], [4.3, 32.8, 4.3], 'steel_metal', { color: 1 });
      addCube(project, 'Head', 'HelmVisor', [-4.4, 28.4, 3.6], [4.4, 29.8, 4.9], 'brass_metal', { color: 1 });
    } else if (params.stylePreset === 'sci-fi') {
      addCube(project, 'Head', 'HelmetDome', [-4.4, 24.4, -4.4], [4.4, 32.8, 4.4], 'armor_slate', { inflate: 0.15, color: 1 });
      addCube(project, 'Head', 'VisorStrip', [-3.6, 27.1, 4.2], [3.6, 29.6, 4.95], 'glass_cyan', { color: 1 });
    }
  }

  if (layers.backpack) {
    addCube(project, 'Body', 'BackpackMain', [-3.2, 14.5, -5.2], [3.2, 22.8, -2.0], 'leather_dark', { color: 2 });
    addCube(project, 'Body', 'BackpackTank', [-1.8, 15.5, -6.4], [1.8, 22.0, -4.9], 'copper_metal', { color: 2 });
    addCube(project, 'Body', 'BackpackCap', [-1.2, 22.0, -6.0], [1.2, 23.4, -5.1], 'brass_metal', { color: 2 });
  }

  // Pack all UV faces strictly without overlap, then paint procedural pixel art!
  repackAllUVs(project, 1);
  paintProceduralProject(project, params.stylePreset);

  return project;
}

export function createObjectBaseProject(params: {
  projectName: string;
  category: ObjectCategory;
  boundingSize: { x: number; y: number; z: number };
  pivotMode: PivotMode;
  resolution?: ResolutionOption;
}): ProjectData {
  const res: ResolutionOption = params.resolution ?? 32;
  const atlasSize = getInitialAtlasSize(res, 'object');
  const now = new Date().toISOString();
  const texId = '0';
  const blankPng = new PixelCanvas(atlasSize, atlasSize, [0, 0, 0, 0]).toPngBase64();

  const { x, y, z } = params.boundingSize;
  const rootOrigin: Vec3 =
    params.pivotMode === 'center'
      ? [0, y / 2, 0]
      : params.pivotMode === 'handle'
        ? [0, Math.min(4, y * 0.2), 0]
        : [0, 0, 0];

  const rootUuid = deterministicUuid(`${params.projectName}:group:root`);

  const project: ProjectData = {
    meta: {
      projectName: params.projectName,
      kind: 'object',
      category: params.category,
      pivotMode: params.pivotMode,
      boundingSize: { x, y, z },
      pixelDensity: res,
      createdAt: now,
      updatedAt: now,
      revision: 1,
      description: `Standalone ${params.category} 3D object (${x}x${y}x${z} units, ${params.pivotMode} pivot).`,
      attachmentSockets: [],
    },
    resolution: { width: atlasSize, height: atlasSize },
    groups: [
      {
        uuid: rootUuid,
        name: 'root',
        parentId: null,
        origin: rootOrigin,
        rotation: [0, 0, 0],
        parentType: 'None',
        color: 0,
        visibility: true,
        isOpen: true,
      },
    ],
    elements: [],
    textures: [
      {
        id: texId,
        uuid: deterministicUuid(`${params.projectName}:tex:primary`),
        name: `${params.projectName}_atlas.png`,
        width: atlasSize,
        height: atlasSize,
        pngBase64: blankPng,
        filter: 'nearest',
        particle: true,
      },
    ],
    primaryTextureId: texId,
    uvCursor: { x: 1, y: 1, shelfHeight: 0 },
  };

  // Provide clean template starter geometry for common categories so objects are immediately usable.
  const halfX = Math.max(1, x / 2);
  const halfZ = Math.max(1, z / 2);
  const yStart = params.pivotMode === 'center' ? -y / 2 : 0;
  const yEnd = yStart + y;

  if (params.category === 'weapon') {
    const handleW = Math.max(1.2, Math.min(2.2, x * 0.25));
    addCube(
      project,
      'root',
      'Grip',
      [-handleW / 2, yStart, -handleW / 2],
      [handleW / 2, yStart + y * 0.65, handleW / 2],
      'wood_handle',
    );
    addCube(
      project,
      'root',
      'CrossGuard',
      [-halfX * 0.6, yStart + y * 0.62, -handleW * 0.8],
      [halfX * 0.6, yStart + y * 0.72, handleW * 0.8],
      'brass_metal',
    );
    addCube(
      project,
      'root',
      'BladeOrHead',
      [-halfX * 0.45, yStart + y * 0.72, -halfZ * 0.45],
      [halfX * 0.45, yEnd, halfZ * 0.45],
      'steel_metal',
    );
  } else if (params.category === 'furniture') {
    const legW = Math.max(1.5, Math.min(3, x * 0.14));
    const topH = Math.max(1.5, y * 0.18);
    addCube(project, 'root', 'TableTop', [-halfX, yEnd - topH, -halfZ], [halfX, yEnd, halfZ], 'wood_handle');
    addCube(project, 'root', 'LegFL', [-halfX + 0.5, yStart, halfZ - legW - 0.5], [-halfX + legW + 0.5, yEnd - topH, halfZ - 0.5], 'leather_dark');
    addCube(project, 'root', 'LegFR', [halfX - legW - 0.5, yStart, halfZ - legW - 0.5], [halfX - 0.5, yEnd - topH, halfZ - 0.5], 'leather_dark');
    addCube(project, 'root', 'LegBL', [-halfX + 0.5, yStart, -halfZ + 0.5], [-halfX + legW + 0.5, yEnd - topH, -halfZ + legW + 0.5], 'leather_dark');
    addCube(project, 'root', 'LegBR', [halfX - legW - 0.5, yStart, -halfZ + 0.5], [halfX - 0.5, yEnd - topH, -halfZ + legW + 0.5], 'leather_dark');
  } else if (params.category === 'prop') {
    addCube(project, 'root', 'PropBase', [-halfX, yStart, -halfZ], [halfX, yEnd, halfZ], 'wood_handle');
  } else {
    // custom / architecture / creature start with a clean empty root ready for edit_geometry
  }

  if (project.elements.length > 0) {
    repackAllUVs(project, 1);
    paintProceduralProject(project, 'steampunk');
  }

  // Ensure UVs can be allocated cleanly for subsequent elements.
  for (const el of project.elements) {
    if (!el.faces.north) {
      el.faces = allocateCuboidUVs(project, el);
    }
  }

  return project;
}
