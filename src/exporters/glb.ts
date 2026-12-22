import {
  FACE_NAMES,
  type BoneGroup,
  type CuboidElement,
  type ProjectData,
  type Vec3,
} from '../types/project.ts';
import {
  eulerDegToQuaternion,
  getCuboidLocalFaces,
  subVec3,
} from '../geometry/math.ts';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

const COMPONENT_FLOAT = 5126;
const COMPONENT_UNSIGNED_SHORT = 5123;
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

// glTF 2.0 sampler nearest-neighbor constants (strictly crisp pixel art)
const FILTER_NEAREST = 9728;
const WRAP_CLAMP_TO_EDGE = 33071;

const BLOCKBENCH_TO_METERS = 1 / 16;

interface BinaryWriterChunk {
  data: Buffer;
  offset: number;
  length: number;
}

class BinBuilder {
  private chunks: Buffer[] = [];
  private offset = 0;

  private padTo4(): void {
    const rem = this.offset % 4;
    if (rem !== 0) {
      const pad = 4 - rem;
      this.chunks.push(Buffer.alloc(pad));
      this.offset += pad;
    }
  }

  append(buf: Buffer): BinaryWriterChunk {
    this.padTo4();
    const start = this.offset;
    this.chunks.push(buf);
    this.offset += buf.byteLength;
    return { data: buf, offset: start, length: buf.byteLength };
  }

  appendFloat32(values: number[]): BinaryWriterChunk {
    const arr = new Float32Array(values);
    return this.append(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
  }

  appendUint16(values: number[]): BinaryWriterChunk {
    const arr = new Uint16Array(values);
    return this.append(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
  }

  build(): Buffer {
    this.padTo4();
    return Buffer.concat(this.chunks);
  }
}

export interface GlbExportResult {
  buffer: Buffer;
  byteLength: number;
  nodeCount: number;
  meshCount: number;
  triangleCount: number;
  vertexCount: number;
}

/**
 * Pure TypeScript glTF 2.0 binary (.glb) packer preserving exact bone hierarchy,
 * local pivot transforms, indexed BufferGeometry meshes, and embedded PNG texture
 * with NearestFilter (magFilter/minFilter: 9728).
 */
export function exportToGlb(project: ProjectData): GlbExportResult {
  const bin = new BinBuilder();
  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const images: Array<Record<string, unknown>> = [];
  const textures: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];

  const pushBufferView = (chunk: BinaryWriterChunk, target?: number): number => {
    const view: Record<string, unknown> = {
      buffer: 0,
      byteOffset: chunk.offset,
      byteLength: chunk.length,
    };
    if (target !== undefined) view.target = target;
    bufferViews.push(view);
    return bufferViews.length - 1;
  };

  // One shared nearest-neighbor sampler for crisp pixel art.
  const samplers = [
    {
      magFilter: FILTER_NEAREST,
      minFilter: FILTER_NEAREST,
      wrapS: WRAP_CLAMP_TO_EDGE,
      wrapT: WRAP_CLAMP_TO_EDGE,
    },
  ];

  const materialIndexByTexId = new Map<string, number>();

  for (const tex of project.textures) {
    const pngBytes = Buffer.from(tex.pngBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
    const imgChunk = bin.append(pngBytes);
    const imgView = pushBufferView(imgChunk);
    const imgIdx = images.length;
    images.push({
      name: tex.name,
      bufferView: imgView,
      mimeType: 'image/png',
    });

    const texIdx = textures.length;
    textures.push({
      name: tex.name,
      sampler: 0,
      source: imgIdx,
    });

    const matIdx = materials.length;
    materials.push({
      name: `mat_${tex.name}`,
      pbrMetallicRoughness: {
        baseColorTexture: { index: texIdx },
        metallicFactor: 0.08,
        roughnessFactor: 0.85,
      },
      alphaMode: 'MASK',
      alphaCutoff: 0.5,
      doubleSided: false,
    });
    materialIndexByTexId.set(tex.id, matIdx);
  }

  const defaultMatIdx = materials.length > 0 ? 0 : undefined;
  const texW = Math.max(1, project.resolution.width);
  const texH = Math.max(1, project.resolution.height);

  let totalTriangles = 0;
  let totalVertices = 0;

  // Build indexed mesh geometry for a cuboid in coordinates relative to el.origin.
  const buildCuboidMesh = (el: CuboidElement): number => {
    const localFaces = getCuboidLocalFaces(el);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const minPos: Vec3 = [Infinity, Infinity, Infinity];
    const maxPos: Vec3 = [-Infinity, -Infinity, -Infinity];

    let vertOffset = 0;
    for (const face of FACE_NAMES) {
      const q = localFaces[face];
      const fuv = el.faces[face];
      const [u1, v1, u2, v2] = fuv?.uv ?? [0, 0, 2, 2];
      // glTF 2.0 UV origin is top-left (same as PNG/Blockbench).
      const uvCorners: Array<[number, number]> = [
        [u1 / texW, v1 / texH], // TL
        [u2 / texW, v1 / texH], // TR
        [u2 / texW, v2 / texH], // BR
        [u1 / texW, v2 / texH], // BL
      ];

      for (let i = 0; i < 4; i++) {
        const rel = subVec3(q.corners[i], el.origin);
        const px = rel[0] * BLOCKBENCH_TO_METERS;
        const py = rel[1] * BLOCKBENCH_TO_METERS;
        const pz = rel[2] * BLOCKBENCH_TO_METERS;
        positions.push(px, py, pz);
        normals.push(q.normal[0], q.normal[1], q.normal[2]);
        uvs.push(uvCorners[i][0], uvCorners[i][1]);

        if (px < minPos[0]) minPos[0] = px;
        if (py < minPos[1]) minPos[1] = py;
        if (pz < minPos[2]) minPos[2] = pz;
        if (px > maxPos[0]) maxPos[0] = px;
        if (py > maxPos[1]) maxPos[1] = py;
        if (pz > maxPos[2]) maxPos[2] = pz;
      }

      // CCW winding matching outward face normal (TL -> BL -> BR, TL -> BR -> TR).
      indices.push(
        vertOffset + 0, vertOffset + 3, vertOffset + 2,
        vertOffset + 0, vertOffset + 2, vertOffset + 1,
      );
      vertOffset += 4;
    }

    totalVertices += vertOffset;
    totalTriangles += indices.length / 3;

    const posView = pushBufferView(bin.appendFloat32(positions), TARGET_ARRAY_BUFFER);
    const normView = pushBufferView(bin.appendFloat32(normals), TARGET_ARRAY_BUFFER);
    const uvView = pushBufferView(bin.appendFloat32(uvs), TARGET_ARRAY_BUFFER);
    const idxView = pushBufferView(bin.appendUint16(indices), TARGET_ELEMENT_ARRAY_BUFFER);

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: COMPONENT_FLOAT,
      count: vertOffset,
      type: 'VEC3',
      min: minPos,
      max: maxPos,
    });

    const normAcc = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: COMPONENT_FLOAT,
      count: vertOffset,
      type: 'VEC3',
    });

    const uvAcc = accessors.length;
    accessors.push({
      bufferView: uvView,
      componentType: COMPONENT_FLOAT,
      count: vertOffset,
      type: 'VEC2',
    });

    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxView,
      componentType: COMPONENT_UNSIGNED_SHORT,
      count: indices.length,
      type: 'SCALAR',
      min: [0],
      max: [vertOffset - 1],
    });

    const firstTexId = el.faces.south?.texture ?? project.primaryTextureId;
    const matIdx = materialIndexByTexId.get(firstTexId) ?? defaultMatIdx;

    const primitive: Record<string, unknown> = {
      attributes: {
        POSITION: posAcc,
        NORMAL: normAcc,
        TEXCOORD_0: uvAcc,
      },
      indices: idxAcc,
      mode: 4, // TRIANGLES
    };
    if (matIdx !== undefined) primitive.material = matIdx;

    const meshIdx = meshes.length;
    meshes.push({
      name: el.name,
      primitives: [primitive],
    });
    return meshIdx;
  };

  const buildGroupNode = (group: BoneGroup, parentOrigin: Vec3): number => {
    const nodeIdx = nodes.length;
    const node: Record<string, unknown> = {
      name: group.name,
    };
    nodes.push(node);

    const relOrigin = subVec3(group.origin, parentOrigin);
    if (relOrigin[0] !== 0 || relOrigin[1] !== 0 || relOrigin[2] !== 0) {
      node.translation = [
        relOrigin[0] * BLOCKBENCH_TO_METERS,
        relOrigin[1] * BLOCKBENCH_TO_METERS,
        relOrigin[2] * BLOCKBENCH_TO_METERS,
      ];
    }
    if (group.rotation[0] !== 0 || group.rotation[1] !== 0 || group.rotation[2] !== 0) {
      node.rotation = eulerDegToQuaternion(group.rotation);
    }

    if (group.parentType || group.socket) {
      node.extras = {
        parentType: group.parentType ?? 'None',
        ...(group.socket ? { socket: group.socket } : {}),
        blockbenchOrigin: [...group.origin],
      };
    }

    const childIndices: number[] = [];

    for (const childGrp of project.groups.filter((g) => g.parentId === group.uuid)) {
      childIndices.push(buildGroupNode(childGrp, group.origin));
    }

    for (const el of project.elements.filter((e) => e.parentGroupId === group.uuid)) {
      if (el.visibility === false) continue;
      const meshIdx = buildCuboidMesh(el);
      const elNodeIdx = nodes.length;
      const elRel = subVec3(el.origin, group.origin);
      const elNode: Record<string, unknown> = {
        name: el.name,
        mesh: meshIdx,
      };
      if (elRel[0] !== 0 || elRel[1] !== 0 || elRel[2] !== 0) {
        elNode.translation = [
          elRel[0] * BLOCKBENCH_TO_METERS,
          elRel[1] * BLOCKBENCH_TO_METERS,
          elRel[2] * BLOCKBENCH_TO_METERS,
        ];
      }
      if (el.rotation[0] !== 0 || el.rotation[1] !== 0 || el.rotation[2] !== 0) {
        elNode.rotation = eulerDegToQuaternion(el.rotation);
      }
      nodes.push(elNode);
      childIndices.push(elNodeIdx);
    }

    if (childIndices.length > 0) {
      node.children = childIndices;
    }
    return nodeIdx;
  };

  const sceneRoots: number[] = [];
  for (const rootGrp of project.groups.filter((g) => g.parentId === null)) {
    sceneRoots.push(buildGroupNode(rootGrp, [0, 0, 0]));
  }

  const binBuf = bin.build();

  const gltf: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: 'voxelcraft-builder-mcp/1.0.0',
      extras: {
        projectName: project.meta.projectName,
        kind: project.meta.kind,
        unitsPerBlock: 16,
        pixelDensity: project.meta.pixelDensity,
        attachmentSockets: project.meta.attachmentSockets,
      },
    },
    scene: 0,
    scenes: [
      {
        name: project.meta.projectName,
        nodes: sceneRoots,
      },
    ],
    nodes,
    meshes,
    materials,
    textures,
    images,
    samplers,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);

  const totalLength = 12 + 8 + jsonChunk.byteLength + 8 + binBuf.byteLength;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(GLB_VERSION, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.byteLength, 0);
  jsonHeader.writeUInt32LE(CHUNK_JSON, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.byteLength, 0);
  binHeader.writeUInt32LE(CHUNK_BIN, 4);

  const buffer = Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binBuf]);

  return {
    buffer,
    byteLength: buffer.byteLength,
    nodeCount: nodes.length,
    meshCount: meshes.length,
    triangleCount: totalTriangles,
    vertexCount: totalVertices,
  };
}
