import {
  FACE_NAMES,
  RESERVED_HUMANOID_BONES,
  type BoneGroup,
  type CuboidElement,
  type ProjectData,
  type Vec3,
} from '../types/project.ts';
import { deterministicUuid } from './math.ts';
import { allocateCuboidUVs, repackAllUVs } from './uvPacker.ts';
import { paintCuboidMaterial } from '../textures/procedural.ts';

export type GeometryOperation =
  | {
      op: 'add_group';
      name: string;
      parent?: string;
      origin: Vec3;
      rotation?: Vec3;
      parentType?: string;
      socket?: string;
    }
  | {
      op: 'add_cuboid';
      name: string;
      parent?: string;
      from: Vec3;
      to: Vec3;
      origin?: Vec3;
      rotation?: Vec3;
      inflate?: number;
      materialTag?: string;
      color?: number;
      uvMode?: 'box' | 'per_face';
      customFaces?: Partial<Record<'north' | 'east' | 'south' | 'west' | 'up' | 'down', [number, number, number, number]>>;
    }
  | {
      op: 'update_cuboid';
      name: string;
      newName?: string;
      from?: Vec3;
      to?: Vec3;
      origin?: Vec3;
      rotation?: Vec3;
      inflate?: number;
      visibility?: boolean;
      materialTag?: string;
      repackUv?: boolean;
    }
  | {
      op: 'delete_node';
      name: string;
    }
  | {
      op: 'duplicate_mirror';
      sourceName: string;
      newName: string;
      targetParent?: string;
      axis?: 'x';
    }
  | {
      op: 'attach_group_to_bone';
      groupName: string;
      targetBone: string;
      socketName?: string;
    }
  | {
      op: 'set_pivot';
      nodeName: string;
      origin: Vec3;
      rotation?: Vec3;
    };

function normalizeNodeName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Node name cannot be empty.');
  const collapsed = trimmed.replace(/\s+/g, '');
  // Prevent accidental spaces on reserved bone names (e.g., "Right Arm" -> "RightArm").
  for (const reserved of RESERVED_HUMANOID_BONES) {
    if (collapsed.toLowerCase() === reserved.toLowerCase()) {
      return reserved;
    }
  }
  if (/\s/.test(trimmed)) {
    throw new Error(`Node name "${raw}" must not contain spaces. Use PascalCase or snake_case (e.g., "${trimmed.replace(/\s+/g, '_')}").`);
  }
  return trimmed;
}

function findGroup(project: ProjectData, name: string): BoneGroup | undefined {
  return project.groups.find((g) => g.name === name);
}

function findElement(project: ProjectData, name: string): CuboidElement | undefined {
  return project.elements.find((e) => e.name === name);
}

function isDescendantGroup(project: ProjectData, candidateId: string, ancestorId: string): boolean {
  let cur = project.groups.find((g) => g.uuid === candidateId);
  const seen = new Set<string>();
  while (cur && cur.parentId) {
    if (seen.has(cur.uuid)) break;
    seen.add(cur.uuid);
    if (cur.parentId === ancestorId) return true;
    cur = project.groups.find((g) => g.uuid === cur!.parentId);
  }
  return false;
}

function collectGroupSubtreeIds(project: ProjectData, rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of project.groups) {
      if (g.parentId && ids.has(g.parentId) && !ids.has(g.uuid)) {
        ids.add(g.uuid);
        changed = true;
      }
    }
  }
  return ids;
}

export interface EditGeometryResult {
  project: ProjectData;
  applied: string[];
  triangleCount: number;
  vertexCount: number;
  cuboidCount: number;
  groupCount: number;
}

/**
 * Applies a batch of geometry operations atomically. If any operation fails,
 * the caller's original project object is untouched.
 */
export function applyGeometryOperations(
  inputProject: ProjectData,
  operations: GeometryOperation[],
): EditGeometryResult {
  const project = structuredClone(inputProject);
  const applied: string[] = [];
  let needsMaterialPaint: CuboidElement[] = [];

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];
    try {
      switch (op.op) {
        case 'add_group': {
          const name = normalizeNodeName(op.name);
          if (findGroup(project, name)) {
            throw new Error(`Group "${name}" already exists.`);
          }
          const parentName = op.parent ? normalizeNodeName(op.parent) : 'root';
          const parentGroup = findGroup(project, parentName);
          if (!parentGroup) {
            throw new Error(`Parent group "${parentName}" not found.`);
          }
          const group: BoneGroup = {
            uuid: deterministicUuid(`${project.meta.projectName}:group:${name}:${project.meta.revision}:${i}`),
            name,
            parentId: parentGroup.uuid,
            origin: [...op.origin],
            rotation: op.rotation ? [...op.rotation] : [0, 0, 0],
            parentType: op.parentType ?? (RESERVED_HUMANOID_BONES.includes(name as never) ? name : 'None'),
            socket: op.socket,
            color: (project.groups.length % 7) + 1,
            visibility: true,
            isOpen: true,
          };
          project.groups.push(group);
          if (op.socket) {
            project.meta.attachmentSockets.push({
              name: op.socket,
              bone: name,
              position: [...op.origin],
              rotation: op.rotation ? [...op.rotation] : [0, 0, 0],
            });
          }
          applied.push(`add_group:${name} -> ${parentName}`);
          break;
        }

        case 'add_cuboid': {
          const name = normalizeNodeName(op.name);
          if (findElement(project, name)) {
            throw new Error(`Cuboid "${name}" already exists.`);
          }
          const parentName = op.parent ? normalizeNodeName(op.parent) : 'root';
          const parentGroup = findGroup(project, parentName);
          if (!parentGroup) {
            throw new Error(`Parent group "${parentName}" not found.`);
          }
          const from: Vec3 = [
            Math.min(op.from[0], op.to[0]),
            Math.min(op.from[1], op.to[1]),
            Math.min(op.from[2], op.to[2]),
          ];
          const to: Vec3 = [
            Math.max(op.from[0], op.to[0]),
            Math.max(op.from[1], op.to[1]),
            Math.max(op.from[2], op.to[2]),
          ];
          if (to[0] === from[0] && to[1] === from[1] && to[2] === from[2]) {
            throw new Error(`Cuboid "${name}" has zero volume.`);
          }

          const uvMode = op.uvMode ?? 'per_face';
          const faces = allocateCuboidUVs(project, { from, to }, project.primaryTextureId, 1);
          if (op.customFaces) {
            for (const face of FACE_NAMES) {
              const cf = op.customFaces[face];
              if (cf) {
                faces[face] = { uv: [...cf], texture: project.primaryTextureId };
              }
            }
          }

          const el: CuboidElement = {
            uuid: deterministicUuid(`${project.meta.projectName}:cube:${name}:${project.meta.revision}:${i}`),
            name,
            type: 'cube',
            parentGroupId: parentGroup.uuid,
            from,
            to,
            origin: op.origin ? [...op.origin] : [...parentGroup.origin],
            rotation: op.rotation ? [...op.rotation] : [0, 0, 0],
            inflate: op.inflate ?? 0,
            color: op.color ?? parentGroup.color ?? 0,
            visibility: true,
            faces,
            materialTag: op.materialTag ?? 'neutral_stone',
            uvMode,
          };
          project.elements.push(el);
          if (op.materialTag) {
            needsMaterialPaint.push(el);
          }
          applied.push(`add_cuboid:${name} in ${parentName}`);
          break;
        }

        case 'update_cuboid': {
          const targetName = normalizeNodeName(op.name);
          const el = findElement(project, targetName);
          if (!el) throw new Error(`Cuboid "${targetName}" not found.`);
          if (op.newName) {
            const nn = normalizeNodeName(op.newName);
            if (nn !== el.name && findElement(project, nn)) {
              throw new Error(`Cannot rename "${el.name}" to "${nn}": name already exists.`);
            }
            el.name = nn;
          }
          if (op.from || op.to) {
            const rawFrom = op.from ?? el.from;
            const rawTo = op.to ?? el.to;
            el.from = [
              Math.min(rawFrom[0], rawTo[0]),
              Math.min(rawFrom[1], rawTo[1]),
              Math.min(rawFrom[2], rawTo[2]),
            ];
            el.to = [
              Math.max(rawFrom[0], rawTo[0]),
              Math.max(rawFrom[1], rawTo[1]),
              Math.max(rawFrom[2], rawTo[2]),
            ];
          }
          if (op.origin) el.origin = [...op.origin];
          if (op.rotation) el.rotation = [...op.rotation];
          if (op.inflate !== undefined) el.inflate = op.inflate;
          if (op.visibility !== undefined) el.visibility = op.visibility;
          if (op.materialTag) {
            el.materialTag = op.materialTag;
            needsMaterialPaint.push(el);
          }
          if (op.repackUv) {
            repackAllUVs(project, 1);
          }
          applied.push(`update_cuboid:${el.name}`);
          break;
        }

        case 'delete_node': {
          const name = normalizeNodeName(op.name);
          const elIdx = project.elements.findIndex((e) => e.name === name);
          if (elIdx !== -1) {
            project.elements.splice(elIdx, 1);
            applied.push(`delete_cuboid:${name}`);
            break;
          }
          const grp = findGroup(project, name);
          if (!grp) throw new Error(`Node "${name}" not found.`);
          if (grp.name === 'root') {
            throw new Error('Cannot delete the "root" bone group.');
          }
          const subtree = collectGroupSubtreeIds(project, grp.uuid);
          project.groups = project.groups.filter((g) => !subtree.has(g.uuid));
          project.elements = project.elements.filter((e) => !subtree.has(e.parentGroupId));
          applied.push(`delete_group:${name} (${subtree.size} groups removed)`);
          break;
        }

        case 'duplicate_mirror': {
          const srcName = normalizeNodeName(op.sourceName);
          const newName = normalizeNodeName(op.newName);
          const srcEl = findElement(project, srcName);
          if (srcEl) {
            if (findElement(project, newName)) {
              throw new Error(`Cuboid "${newName}" already exists.`);
            }
            const targetGroup = op.targetParent
              ? findGroup(project, normalizeNodeName(op.targetParent))
              : project.groups.find((g) => g.uuid === srcEl.parentGroupId);
            if (!targetGroup) {
              throw new Error(`Target parent group "${op.targetParent}" not found.`);
            }
            const mirroredFrom: Vec3 = [-Math.max(srcEl.from[0], srcEl.to[0]), srcEl.from[1], srcEl.from[2]];
            const mirroredTo: Vec3 = [-Math.min(srcEl.from[0], srcEl.to[0]), srcEl.to[1], srcEl.to[2]];
            const mirroredOrigin: Vec3 = [-srcEl.origin[0], srcEl.origin[1], srcEl.origin[2]];
            const mirroredRotation: Vec3 = [srcEl.rotation[0], -srcEl.rotation[1], -srcEl.rotation[2]];

            const faces = allocateCuboidUVs(
              project,
              { from: mirroredFrom, to: mirroredTo },
              project.primaryTextureId,
              1,
            );
            const clone: CuboidElement = {
              uuid: deterministicUuid(`${project.meta.projectName}:cube:${newName}:${project.meta.revision}:${i}`),
              name: newName,
              type: 'cube',
              parentGroupId: targetGroup.uuid,
              from: mirroredFrom,
              to: mirroredTo,
              origin: mirroredOrigin,
              rotation: mirroredRotation,
              inflate: srcEl.inflate,
              color: targetGroup.color ?? srcEl.color,
              visibility: srcEl.visibility,
              faces,
              materialTag: srcEl.materialTag,
              uvMode: srcEl.uvMode,
            };
            project.elements.push(clone);
            needsMaterialPaint.push(clone);
            applied.push(`duplicate_mirror:${srcName} -> ${newName}`);
            break;
          }

          // Otherwise mirror an entire group subtree along X!
          const srcGrp = findGroup(project, srcName);
          if (!srcGrp) throw new Error(`Source node "${srcName}" not found for duplicate_mirror.`);
          if (findGroup(project, newName)) throw new Error(`Group "${newName}" already exists.`);
          const parentGrp = op.targetParent
            ? findGroup(project, normalizeNodeName(op.targetParent))
            : project.groups.find((g) => g.uuid === srcGrp.parentId);
          if (!parentGrp) {
            throw new Error(`Target parent group not found for mirrored group "${newName}".`);
          }
          const newGrpUuid = deterministicUuid(`${project.meta.projectName}:group:${newName}:${project.meta.revision}:${i}`);
          const mirroredGrp: BoneGroup = {
            uuid: newGrpUuid,
            name: newName,
            parentId: parentGrp.uuid,
            origin: [-srcGrp.origin[0], srcGrp.origin[1], srcGrp.origin[2]],
            rotation: [srcGrp.rotation[0], -srcGrp.rotation[1], -srcGrp.rotation[2]],
            parentType: RESERVED_HUMANOID_BONES.includes(newName as never) ? newName : 'None',
            color: (project.groups.length % 7) + 1,
            visibility: true,
            isOpen: true,
          };
          project.groups.push(mirroredGrp);
          const childEls = project.elements.filter((e) => e.parentGroupId === srcGrp.uuid);
          for (let ci = 0; ci < childEls.length; ci++) {
            const c = childEls[ci];
            const cName = `${newName}_${c.name}`;
            const mFrom: Vec3 = [-Math.max(c.from[0], c.to[0]), c.from[1], c.from[2]];
            const mTo: Vec3 = [-Math.min(c.from[0], c.to[0]), c.to[1], c.to[2]];
            const faces = allocateCuboidUVs(project, { from: mFrom, to: mTo }, project.primaryTextureId, 1);
            const mCube: CuboidElement = {
              uuid: deterministicUuid(`${project.meta.projectName}:cube:${cName}:${i}:${ci}`),
              name: cName,
              type: 'cube',
              parentGroupId: newGrpUuid,
              from: mFrom,
              to: mTo,
              origin: [-c.origin[0], c.origin[1], c.origin[2]],
              rotation: [c.rotation[0], -c.rotation[1], -c.rotation[2]],
              inflate: c.inflate,
              color: mirroredGrp.color,
              visibility: c.visibility,
              faces,
              materialTag: c.materialTag,
              uvMode: c.uvMode,
            };
            project.elements.push(mCube);
            needsMaterialPaint.push(mCube);
          }
          applied.push(`duplicate_mirror_group:${srcName} -> ${newName} (${childEls.length} cubes)`);
          break;
        }

        case 'attach_group_to_bone': {
          const groupName = normalizeNodeName(op.groupName);
          const targetBoneName = normalizeNodeName(op.targetBone);
          const grp = findGroup(project, groupName);
          if (!grp) throw new Error(`Group "${groupName}" not found.`);
          const targetBone = findGroup(project, targetBoneName);
          if (!targetBone) throw new Error(`Target bone "${targetBoneName}" not found.`);
          if (grp.uuid === targetBone.uuid) {
            throw new Error(`Cannot attach group "${groupName}" to itself.`);
          }
          if (isDescendantGroup(project, targetBone.uuid, grp.uuid)) {
            throw new Error(`Cannot create cyclic hierarchy: "${targetBoneName}" is a descendant of "${groupName}".`);
          }
          grp.parentId = targetBone.uuid;
          if (op.socketName) {
            grp.socket = op.socketName;
            project.meta.attachmentSockets = project.meta.attachmentSockets.filter(
              (s) => s.name !== op.socketName,
            );
            project.meta.attachmentSockets.push({
              name: op.socketName,
              bone: targetBone.name,
              position: [...grp.origin],
              rotation: [...grp.rotation],
            });
          }
          applied.push(`attach_group_to_bone:${groupName} -> ${targetBoneName}`);
          break;
        }

        case 'set_pivot': {
          const nodeName = normalizeNodeName(op.nodeName);
          const grp = findGroup(project, nodeName);
          if (grp) {
            grp.origin = [...op.origin];
            if (op.rotation) grp.rotation = [...op.rotation];
            applied.push(`set_pivot:group:${nodeName}`);
            break;
          }
          const el = findElement(project, nodeName);
          if (el) {
            el.origin = [...op.origin];
            if (op.rotation) el.rotation = [...op.rotation];
            applied.push(`set_pivot:cuboid:${nodeName}`);
            break;
          }
          throw new Error(`Node "${nodeName}" not found.`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Atomic edit_geometry failed at operation #${i} (${op.op}): ${msg}`);
    }
  }

  // Paint newly added cuboids that have a materialTag so they are immediately visible in previews.
  if (needsMaterialPaint.length > 0) {
    for (const el of needsMaterialPaint) {
      paintCuboidMaterial(project, el, el.materialTag ?? 'neutral_stone');
    }
  }

  const cuboidCount = project.elements.length;
  return {
    project,
    applied,
    triangleCount: cuboidCount * 12,
    vertexCount: cuboidCount * 24,
    cuboidCount,
    groupCount: project.groups.length,
  };
}
