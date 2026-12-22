import { gzipSync } from 'node:zlib';
import {
  FACE_NAMES,
  type BoneGroup,
  type ProjectData,
} from '../types/project.ts';
import { round4 } from '../geometry/math.ts';

interface BbmodelOutlinerGroup {
  name: string;
  origin: [number, number, number];
  rotation: [number, number, number];
  color: number;
  uuid: string;
  export: boolean;
  mirror_uv: boolean;
  isOpen: boolean;
  locked: boolean;
  visibility: boolean;
  autouv: number;
  children: Array<string | BbmodelOutlinerGroup>;
}

export interface BbmodelExportResult {
  json: string;
  object: Record<string, unknown>;
  rawBytes: number;
  gzipBytes: number;
}

function buildOutlinerNode(group: BoneGroup, project: ProjectData): BbmodelOutlinerGroup {
  const childGroups = project.groups
    .filter((g) => g.parentId === group.uuid)
    .map((cg) => buildOutlinerNode(cg, project));
  const childElements = project.elements
    .filter((el) => el.parentGroupId === group.uuid)
    .map((el) => el.uuid);

  return {
    name: group.name,
    origin: [round4(group.origin[0]), round4(group.origin[1]), round4(group.origin[2])],
    rotation: [round4(group.rotation[0]), round4(group.rotation[1]), round4(group.rotation[2])],
    color: group.color ?? 0,
    uuid: group.uuid,
    export: true,
    mirror_uv: false,
    isOpen: group.isOpen ?? true,
    locked: false,
    visibility: group.visibility ?? true,
    autouv: 0,
    children: [...childGroups, ...childElements],
  };
}

/**
 * Exports a ProjectData object into a valid Blockbench .bbmodel JSON document
 * compatible with Blockbench 4.x/5.x and Minecraft Figura avatars.
 */
export function exportToBbmodel(project: ProjectData): BbmodelExportResult {
  const textureIndexById = new Map<string, number>();
  project.textures.forEach((t, idx) => textureIndexById.set(t.id, idx));

  const elements = project.elements.map((el) => {
    const faces: Record<string, unknown> = {};
    for (const face of FACE_NAMES) {
      const f = el.faces[face];
      const texIdx = f?.texture !== undefined ? (textureIndexById.get(f.texture) ?? 0) : 0;
      const entry: Record<string, unknown> = {
        uv: f ? f.uv.map(round4) : [0, 0, 2, 2],
        texture: texIdx,
      };
      if (f?.rotation) entry.rotation = f.rotation;
      faces[face] = entry;
    }

    return {
      name: el.name,
      box_uv: false,
      rescale: false,
      locked: false,
      light_emission: 0,
      render_order: 'default',
      allow_mirror_modeling: true,
      from: [round4(el.from[0]), round4(el.from[1]), round4(el.from[2])],
      to: [round4(el.to[0]), round4(el.to[1]), round4(el.to[2])],
      inflate: el.inflate ?? 0,
      autouv: 0,
      color: el.color ?? 0,
      origin: [round4(el.origin[0]), round4(el.origin[1]), round4(el.origin[2])],
      rotation: [round4(el.rotation[0]), round4(el.rotation[1]), round4(el.rotation[2])],
      visibility: el.visibility ?? true,
      uv_offset: [0, 0],
      faces,
      type: 'cube',
      uuid: el.uuid,
    };
  });

  const rootGroups = project.groups.filter((g) => g.parentId === null);
  const outliner: Array<string | BbmodelOutlinerGroup> = rootGroups.map((g) =>
    buildOutlinerNode(g, project),
  );

  // Include any unattached elements at top level defensively.
  const knownGroupIds = new Set(project.groups.map((g) => g.uuid));
  for (const el of project.elements) {
    if (!knownGroupIds.has(el.parentGroupId)) {
      outliner.push(el.uuid);
    }
  }

  const textures = project.textures.map((t, idx) => ({
    path: `${t.name}`,
    name: t.name,
    folder: 'textures',
    namespace: '',
    id: String(idx),
    width: t.width,
    height: t.height,
    uv_width: project.resolution.width,
    uv_height: project.resolution.height,
    particle: Boolean(t.particle ?? idx === 0),
    layers_enabled: false,
    sync_to_project: '',
    render_mode: 'default',
    render_sides: 'auto',
    frame_time: 1,
    frame_order_type: 'loop',
    frame_order: '',
    frame_interpolate: false,
    visible: true,
    internal: true,
    saved: true,
    uuid: t.uuid,
    source: `data:image/png;base64,${t.pngBase64}`,
  }));

  const doc: Record<string, unknown> = {
    meta: {
      format_version: '4.10',
      model_format: 'free',
      box_uv: false,
      creation_time: Date.parse(project.meta.createdAt) || Date.now(),
      voxelcraft_meta: {
        kind: project.meta.kind,
        stylePreset: project.meta.stylePreset,
        category: project.meta.category,
        pivotMode: project.meta.pivotMode,
        pixelDensity: project.meta.pixelDensity,
        revision: project.meta.revision,
        attachmentSockets: project.meta.attachmentSockets,
      },
    },
    name: project.meta.projectName,
    model_identifier: project.meta.projectName.toLowerCase(),
    visible_box: [2, 2, 1],
    variable_placeholders: '',
    variable_placeholder_buttons: [],
    timeline_setups: [],
    unhandled_root_fields: {},
    resolution: {
      width: project.resolution.width,
      height: project.resolution.height,
    },
    elements,
    outliner,
    textures,
    animations: [],
  };

  // Compact JSON keeps .bbmodel tightly under Figura's 100 KB compressed budget.
  const json = JSON.stringify(doc);
  const rawBuf = Buffer.from(json, 'utf8');
  const gzipBuf = gzipSync(rawBuf, { level: 9 });

  return {
    json,
    object: doc,
    rawBytes: rawBuf.byteLength,
    gzipBytes: gzipBuf.byteLength,
  };
}
