import fs from 'node:fs';
import {
  FACE_NAMES,
  type CharacterLayerFlags,
  type ObjectCategory,
  type PivotMode,
  type ProjectData,
  type ResolutionOption,
  type StylePreset,
  type Vec3,
} from '../types/project.ts';
import { WorkspaceStore } from '../store/workspaceStore.ts';
import { resolveExportDir, resolveSafeChild } from '../store/pathGuard.ts';
import {
  createCharacterBaseProject,
  createObjectBaseProject,
} from '../geometry/humanoidRig.ts';
import {
  applyGeometryOperations,
  type GeometryOperation,
} from '../geometry/operations.ts';
import { PixelCanvas, parseHexColor } from '../textures/pixelCanvas.ts';
import { paintProceduralProject } from '../textures/procedural.ts';
import { generateAiPixelTexture } from '../textures/aiTexture.ts';
import {
  renderProjectPreview,
  type PreviewView,
} from '../render/rasterizer.ts';
import { exportToBbmodel } from '../exporters/bbmodel.ts';
import { exportToGlb } from '../exporters/glb.ts';
import { exportFiguraBundle } from '../exporters/figuraBundle.ts';
import { computeProjectStats, validateAsset } from '../validators/validateAsset.ts';

export type PaintOp =
  | { op: 'rect'; x: number; y: number; w: number; h: number; color: string; outline?: boolean }
  | { op: 'pixels'; points: Array<{ x: number; y: number; color: string }> }
  | { op: 'line'; x0: number; y0: number; x1: number; y1: number; color: string }
  | { op: 'fill'; x: number; y: number; color: string }
  | {
      op: 'noise_shade';
      x: number;
      y: number;
      w: number;
      h: number;
      color?: string;
      intensity?: number;
      seed?: number;
      bevel?: boolean;
    };

export function handleCreateCharacterBase(
  store: WorkspaceStore,
  args: {
    projectName: string;
    stylePreset: StylePreset;
    resolution: ResolutionOption;
    includeLayers?: Partial<CharacterLayerFlags>;
  },
) {
  const project = createCharacterBaseProject({
    projectName: args.projectName,
    stylePreset: args.stylePreset,
    resolution: args.resolution,
    includeLayers: args.includeLayers ?? {},
  });
  const saved = store.save(project, 'create_character_base', false);
  const stats = computeProjectStats(saved);
  return {
    projectName: saved.meta.projectName,
    revision: saved.meta.revision,
    kind: saved.meta.kind,
    stylePreset: saved.meta.stylePreset,
    resolution: saved.resolution,
    pixelDensity: saved.meta.pixelDensity,
    bones: saved.groups.map((g) => g.name),
    stats,
  };
}

export function handleCreateObjectProject(
  store: WorkspaceStore,
  args: {
    projectName: string;
    category: ObjectCategory;
    boundingSize: { x: number; y: number; z: number };
    pivotMode: PivotMode;
    resolution?: ResolutionOption;
  },
) {
  const project = createObjectBaseProject({
    projectName: args.projectName,
    category: args.category,
    boundingSize: args.boundingSize,
    pivotMode: args.pivotMode,
    resolution: args.resolution ?? 32,
  });
  const saved = store.save(project, 'create_object_project', false);
  const stats = computeProjectStats(saved);
  return {
    projectName: saved.meta.projectName,
    revision: saved.meta.revision,
    kind: saved.meta.kind,
    category: saved.meta.category,
    pivotMode: saved.meta.pivotMode,
    resolution: saved.resolution,
    stats,
  };
}

export function handleEditGeometry(
  store: WorkspaceStore,
  args: {
    projectName: string;
    operations: GeometryOperation[];
  },
) {
  const current = store.get(args.projectName);
  const result = applyGeometryOperations(current, args.operations);
  const saved = store.save(result.project, `edit_geometry (${args.operations.length} ops)`);
  const stats = computeProjectStats(saved);
  return {
    projectName: saved.meta.projectName,
    revision: saved.meta.revision,
    applied: result.applied,
    outline: buildCompactOutline(saved),
    stats,
  };
}

export async function handlePaintTexture(
  store: WorkspaceStore,
  args: {
    projectName: string;
    textureId?: string;
    mode: 'pixel_ops' | 'ai_generate' | 'procedural_palette';
    ops?: PaintOp[];
    aiPrompt?: string;
    maxColors?: number;
    stylePreset?: StylePreset;
    materialOverrides?: Record<string, string>;
  },
) {
  const project = store.get(args.projectName);
  const texId = args.textureId ?? project.primaryTextureId;
  const tex = project.textures.find((t) => t.id === texId);
  if (!tex) {
    throw new Error(
      `Texture "${texId}" not found in project "${args.projectName}". Available: ${project.textures.map((t) => t.id).join(', ')}.`,
    );
  }

  let appliedOps = 0;
  let provider: string | undefined;

  if (args.mode === 'procedural_palette') {
    const preset = args.stylePreset ?? project.meta.stylePreset ?? 'steampunk';
    const res = paintProceduralProject(project, preset, args.materialOverrides);
    appliedOps = res.paintedElements;
    provider = `procedural:${preset}`;
  } else if (args.mode === 'ai_generate') {
    if (!args.aiPrompt || !args.aiPrompt.trim()) {
      throw new Error('ai_generate mode requires a non-empty aiPrompt.');
    }
    const generated = await generateAiPixelTexture({
      prompt: args.aiPrompt.trim(),
      targetWidth: tex.width,
      targetHeight: tex.height,
      maxColors: args.maxColors ?? 32,
    });
    tex.width = generated.canvas.width;
    tex.height = generated.canvas.height;
    tex.pngBase64 = generated.canvas.toPngBase64();
    tex.filter = 'nearest';
    provider = `${generated.provider}:${generated.model}`;
    appliedOps = 1;
  } else {
    const canvas = PixelCanvas.fromPngBase64(tex.pngBase64);
    const ops = args.ops ?? [];
    for (const op of ops) {
      switch (op.op) {
        case 'rect': {
          const c = parseHexColor(op.color);
          if (op.outline) {
            canvas.strokeRect(op.x, op.y, op.w, op.h, c);
          } else {
            canvas.fillRect(op.x, op.y, op.w, op.h, c);
          }
          break;
        }
        case 'pixels': {
          for (const pt of op.points) {
            canvas.setPixel(pt.x, pt.y, parseHexColor(pt.color));
          }
          break;
        }
        case 'line': {
          canvas.drawLine(op.x0, op.y0, op.x1, op.y1, parseHexColor(op.color));
          break;
        }
        case 'fill': {
          canvas.floodFill(op.x, op.y, parseHexColor(op.color));
          break;
        }
        case 'noise_shade': {
          const base = op.color ? parseHexColor(op.color) : null;
          canvas.noiseShadeRect(
            op.x,
            op.y,
            op.w,
            op.h,
            base,
            op.intensity ?? 18,
            op.seed ?? 42,
            Boolean(op.bevel),
          );
          break;
        }
      }
      appliedOps++;
    }
    tex.pngBase64 = canvas.toPngBase64();
    tex.filter = 'nearest';
    provider = 'pixel_ops';
  }

  const saved = store.save(project, `paint_texture:${args.mode}`);
  const stats = computeProjectStats(saved);
  return {
    projectName: saved.meta.projectName,
    revision: saved.meta.revision,
    textureId: tex.id,
    width: tex.width,
    height: tex.height,
    filter: tex.filter,
    mode: args.mode,
    provider,
    appliedOps,
    pngBytes: Buffer.from(tex.pngBase64, 'base64').byteLength,
    estimatedBbmodelGzipBytes: stats.estimatedBbmodelGzipBytes,
  };
}

export function handleInspectProject(
  store: WorkspaceStore,
  args: {
    projectName: string;
    include: 'outline' | 'uv_map' | 'stats' | 'full_json';
  },
) {
  const project = store.get(args.projectName);
  const stats = computeProjectStats(project);

  switch (args.include) {
    case 'stats':
      return {
        projectName: project.meta.projectName,
        revision: project.meta.revision,
        kind: project.meta.kind,
        stats,
        attachmentSockets: project.meta.attachmentSockets,
        undoSnapshots: store.getHistoryCount(project.meta.projectName),
      };
    case 'uv_map':
      return {
        projectName: project.meta.projectName,
        revision: project.meta.revision,
        resolution: project.resolution,
        uvMap: project.elements.map((el) => ({
          name: el.name,
          materialTag: el.materialTag,
          faces: Object.fromEntries(
            FACE_NAMES.map((f) => [f, el.faces[f]?.uv ?? null]),
          ),
        })),
      };
    case 'full_json':
      return {
        projectName: project.meta.projectName,
        revision: project.meta.revision,
        stats,
        project,
      };
    case 'outline':
    default:
      return {
        projectName: project.meta.projectName,
        revision: project.meta.revision,
        kind: project.meta.kind,
        stats,
        outline: buildCompactOutline(project),
        attachmentSockets: project.meta.attachmentSockets,
      };
  }
}

export function handleRenderPreview(
  store: WorkspaceStore,
  args: {
    projectName: string;
    views: PreviewView[];
    showWireframe?: boolean;
    width?: number;
    height?: number;
  },
) {
  const project = store.get(args.projectName);
  const rendered = args.views.map((view) => {
    const pngBuffer = renderProjectPreview(project, view, {
      showWireframe: Boolean(args.showWireframe),
      width: args.width ?? 384,
      height: args.height ?? 384,
    });
    return {
      view,
      mimeType: 'image/png' as const,
      data: pngBuffer.toString('base64'),
      bytes: pngBuffer.byteLength,
    };
  });
  return {
    projectName: project.meta.projectName,
    revision: project.meta.revision,
    rendered,
  };
}

export function handleValidateAsset(
  store: WorkspaceStore,
  args: {
    projectName: string;
    target: 'figura' | 'animation_studio' | 'both';
  },
) {
  const project = store.get(args.projectName);
  return validateAsset(project, args.target);
}

export function handleExportAsset(
  store: WorkspaceStore,
  args: {
    projectName: string;
    formats: Array<'bbmodel' | 'glb' | 'png_atlas' | 'figura_bundle'>;
    outputDir?: string;
  },
) {
  const project = store.get(args.projectName);
  const outRoot = resolveExportDir(store.getWorkspaceDir(), args.outputDir, true);
  fs.mkdirSync(outRoot, { recursive: true });

  const written: Array<{ format: string; path: string; bytes: number; gzipBytes?: number }> = [];

  for (const fmt of args.formats) {
    switch (fmt) {
      case 'bbmodel': {
        const bb = exportToBbmodel(project);
        const target = resolveSafeChild(outRoot, `${project.meta.projectName}.bbmodel`);
        fs.writeFileSync(target, bb.json, 'utf8');
        written.push({
          format: 'bbmodel',
          path: target,
          bytes: bb.rawBytes,
          gzipBytes: bb.gzipBytes,
        });
        break;
      }
      case 'glb': {
        const glb = exportToGlb(project);
        const target = resolveSafeChild(outRoot, `${project.meta.projectName}.glb`);
        fs.writeFileSync(target, glb.buffer);
        written.push({
          format: 'glb',
          path: target,
          bytes: glb.byteLength,
        });
        break;
      }
      case 'png_atlas': {
        const tex =
          project.textures.find((t) => t.id === project.primaryTextureId) ??
          project.textures[0];
        if (!tex) throw new Error('No texture available to export.');
        const buf = Buffer.from(tex.pngBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
        const target = resolveSafeChild(outRoot, `${project.meta.projectName}_atlas.png`);
        fs.writeFileSync(target, buf);
        written.push({
          format: 'png_atlas',
          path: target,
          bytes: buf.byteLength,
        });
        break;
      }
      case 'figura_bundle': {
        const bundle = exportFiguraBundle(project, outRoot);
        for (const f of bundle.files) {
          written.push({
            format: 'figura_bundle',
            path: f,
            bytes: fs.statSync(f).size,
            gzipBytes: f.endsWith('.bbmodel') ? bundle.bbmodelGzipBytes : undefined,
          });
        }
        break;
      }
    }
  }

  return {
    projectName: project.meta.projectName,
    revision: project.meta.revision,
    outputDir: outRoot,
    files: written,
  };
}

export function buildCompactOutline(project: ProjectData): string {
  const lines: string[] = [];
  const fmtVec = (v: Vec3) => `[${v.map((n) => Math.round(n * 100) / 100).join(',')}]`;

  const visit = (groupId: string | null, depth: number) => {
    const groups = project.groups.filter((g) => g.parentId === groupId);
    for (const g of groups) {
      const pad = '  '.repeat(depth);
      const rotTag =
        g.rotation[0] || g.rotation[1] || g.rotation[2] ? ` rot=${fmtVec(g.rotation)}` : '';
      lines.push(`${pad}${g.name} (pivot=${fmtVec(g.origin)}${rotTag})`);
      const cubes = project.elements.filter((e) => e.parentGroupId === g.uuid);
      for (const c of cubes) {
        const cRot =
          c.rotation[0] || c.rotation[1] || c.rotation[2] ? `, rot=${fmtVec(c.rotation)}` : '';
        lines.push(
          `${pad}  - ${c.name} [${fmtVec(c.from)} -> ${fmtVec(c.to)}${cRot}, pivot=${fmtVec(c.origin)}]`,
        );
      }
      visit(g.uuid, depth + 1);
    }
  };

  visit(null, 0);
  return lines.join('\n');
}
