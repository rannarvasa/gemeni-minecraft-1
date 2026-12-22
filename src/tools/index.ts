import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WorkspaceStore } from '../store/workspaceStore.ts';
import {
  handleCreateCharacterBase,
  handleCreateObjectProject,
  handleEditGeometry,
  handleExportAsset,
  handleInspectProject,
  handlePaintTexture,
  handleRenderPreview,
  handleValidateAsset,
  type PaintOp,
} from './handlers.ts';
import type { GeometryOperation } from '../geometry/operations.ts';
import { buildSteampunkMan } from '../scripts/steampunkManBuilder.ts';

const vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

const geometryOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_group'),
    name: z.string().min(1),
    parent: z.string().optional(),
    origin: vec3Schema,
    rotation: vec3Schema.optional(),
    parentType: z.string().optional(),
    socket: z.string().optional(),
  }),
  z.object({
    op: z.literal('add_cuboid'),
    name: z.string().min(1),
    parent: z.string().optional(),
    from: vec3Schema,
    to: vec3Schema,
    origin: vec3Schema.optional(),
    rotation: vec3Schema.optional(),
    inflate: z.number().optional(),
    materialTag: z.string().optional(),
    color: z.number().int().min(0).max(7).optional(),
    uvMode: z.enum(['box', 'per_face']).optional(),
  }),
  z.object({
    op: z.literal('update_cuboid'),
    name: z.string().min(1),
    newName: z.string().optional(),
    from: vec3Schema.optional(),
    to: vec3Schema.optional(),
    origin: vec3Schema.optional(),
    rotation: vec3Schema.optional(),
    inflate: z.number().optional(),
    visibility: z.boolean().optional(),
    materialTag: z.string().optional(),
    repackUv: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('delete_node'),
    name: z.string().min(1),
  }),
  z.object({
    op: z.literal('duplicate_mirror'),
    sourceName: z.string().min(1),
    newName: z.string().min(1),
    targetParent: z.string().optional(),
    axis: z.literal('x').optional(),
  }),
  z.object({
    op: z.literal('attach_group_to_bone'),
    groupName: z.string().min(1),
    targetBone: z.string().min(1),
    socketName: z.string().optional(),
  }),
  z.object({
    op: z.literal('set_pivot'),
    nodeName: z.string().min(1),
    origin: vec3Schema,
    rotation: vec3Schema.optional(),
  }),
]);

const paintOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('rect'),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    w: z.number().int().min(1),
    h: z.number().int().min(1),
    color: z.string(),
    outline: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('pixels'),
    points: z.array(
      z.object({
        x: z.number().int().min(0),
        y: z.number().int().min(0),
        color: z.string(),
      }),
    ),
  }),
  z.object({
    op: z.literal('line'),
    x0: z.number().int(),
    y0: z.number().int(),
    x1: z.number().int(),
    y1: z.number().int(),
    color: z.string(),
  }),
  z.object({
    op: z.literal('fill'),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    color: z.string(),
  }),
  z.object({
    op: z.literal('noise_shade'),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    w: z.number().int().min(1),
    h: z.number().int().min(1),
    color: z.string().optional(),
    intensity: z.number().optional(),
    seed: z.number().int().optional(),
    bevel: z.boolean().optional(),
  }),
]);

function okJson(payload: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function errResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

export function registerAllTools(server: McpServer, store: WorkspaceStore): void {
  server.registerTool(
    'create_character_base',
    {
      title: 'Create Character Base',
      description:
        'Initialize a 2-block (32 Blockbench unit) rigged humanoid with exact Figura ParentType bones, joint pivots, non-overlapping pixel-art UVs, and optional starter clothing/armor layers.',
      inputSchema: {
        projectName: z.string().min(1).describe('Safe project identifier (letters, digits, _, -).'),
        stylePreset: z
          .enum(['steampunk', 'medieval', 'sci-fi', 'blank'])
          .default('steampunk')
          .describe('Material and starter armor style preset.'),
        resolution: z
          .union([z.literal(32), z.literal(64), z.literal(128)])
          .default(32)
          .describe('Pixel density standard (32 px/block default HD standard, 64, or 128).'),
        includeLayers: z
          .object({
            jacket: z.boolean().optional(),
            hatOrGoggles: z.boolean().optional(),
            boots: z.boolean().optional(),
            belt: z.boolean().optional(),
            backpack: z.boolean().optional(),
          })
          .optional()
          .describe('Optional layered clothing/equipment starter cuboids.'),
      },
    },
    async (args) => {
      try {
        return okJson(handleCreateCharacterBase(store, args));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'create_object_project',
    {
      title: 'Create Object Project',
      description:
        'Initialize a standalone 3D object/prop project (weapon, prop, furniture, creature, architecture, custom) with clean root pivot and crisp nearest-neighbor pixel canvas.',
      inputSchema: {
        projectName: z.string().min(1),
        category: z
          .enum(['prop', 'weapon', 'furniture', 'creature', 'architecture', 'custom'])
          .default('prop'),
        boundingSize: z.object({
          x: z.number().positive(),
          y: z.number().positive(),
          z: z.number().positive(),
        }),
        pivotMode: z
          .enum(['bottom_center', 'center', 'handle'])
          .default('bottom_center'),
        resolution: z
          .union([z.literal(32), z.literal(64), z.literal(128)])
          .optional(),
      },
    },
    async (args) => {
      try {
        return okJson(handleCreateObjectProject(store, args));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'edit_geometry',
    {
      title: 'Edit Geometry (Atomic Batch)',
      description:
        'Atomically apply geometry operations (add_group, add_cuboid, update_cuboid, delete_node, duplicate_mirror along X, attach_group_to_bone, set_pivot) with automatic non-overlapping UV packing and strict bone naming.',
      inputSchema: {
        projectName: z.string().min(1),
        operations: z.array(geometryOpSchema).min(1),
      },
    },
    async (args) => {
      try {
        return okJson(
          handleEditGeometry(store, {
            projectName: args.projectName,
            operations: args.operations as GeometryOperation[],
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'paint_texture',
    {
      title: 'Paint Texture (Pixel-Art)',
      description:
        'Paint crisp pixel art directly onto the project PNG buffer via pixel_ops (rect, pixels, line, fill, noise_shade), procedural_palette, or configurable ai_generate with automatic nearest-neighbor resize and quantization.',
      inputSchema: {
        projectName: z.string().min(1),
        textureId: z.string().optional(),
        mode: z.enum(['pixel_ops', 'ai_generate', 'procedural_palette']),
        ops: z.array(paintOpSchema).optional(),
        aiPrompt: z.string().optional(),
        maxColors: z.number().int().min(2).max(256).optional(),
        stylePreset: z.enum(['steampunk', 'medieval', 'sci-fi', 'blank']).optional(),
        materialOverrides: z.record(z.string(), z.string()).optional(),
      },
    },
    async (args) => {
      try {
        return okJson(
          await handlePaintTexture(store, {
            projectName: args.projectName,
            textureId: args.textureId,
            mode: args.mode,
            ops: args.ops as PaintOp[] | undefined,
            aiPrompt: args.aiPrompt,
            maxColors: args.maxColors,
            stylePreset: args.stylePreset,
            materialOverrides: args.materialOverrides,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'inspect_project',
    {
      title: 'Inspect Project',
      description:
        'Inspect a project returning compact hierarchical outline, UV face map, geometry/size stats, or full JSON.',
      inputSchema: {
        projectName: z.string().min(1),
        include: z.enum(['outline', 'uv_map', 'stats', 'full_json']).default('outline'),
      },
    },
    async (args) => {
      try {
        return okJson(handleInspectProject(store, args));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'render_preview',
    {
      title: 'Render Preview PNGs',
      description:
        'Render headless orthographic and isometric PNG previews (front, back, left, right, iso) returned as MCP image content blocks so agents can visually verify silhouettes, proportions, pivots, and textures.',
      inputSchema: {
        projectName: z.string().min(1),
        views: z
          .array(z.enum(['front', 'back', 'left', 'right', 'iso']))
          .min(1)
          .default(['front', 'back', 'iso']),
        showWireframe: z.boolean().optional().default(false),
        width: z.number().int().min(128).max(1024).optional(),
        height: z.number().int().min(128).max(1024).optional(),
      },
    },
    async (args) => {
      try {
        const result = handleRenderPreview(store, args);
        const content: Array<
          | { type: 'text'; text: string }
          | { type: 'image'; data: string; mimeType: string }
        > = [
          {
            type: 'text',
            text: `Rendered ${result.rendered.length} view(s) for "${result.projectName}" (rev ${result.revision}): ${result.rendered.map((r) => `${r.view} (${r.bytes}B)`).join(', ')}`,
          },
        ];
        for (const r of result.rendered) {
          content.push({
            type: 'image',
            data: r.data,
            mimeType: r.mimeType,
          });
        }
        return { content };
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'validate_asset',
    {
      title: 'Validate Asset',
      description:
        'Validate bone naming, joint pivots, UV overlap/bounds, triangle budget (>2,500 warning), and compressed .bbmodel size (>100 KB error for Figura) with actionable fix suggestions.',
      inputSchema: {
        projectName: z.string().min(1),
        target: z.enum(['figura', 'animation_studio', 'both']).default('both'),
      },
    },
    async (args) => {
      try {
        return okJson(handleValidateAsset(store, args) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'export_asset',
    {
      title: 'Export Asset to Disk',
      description:
        'Export rigged asset files directly to disk in .bbmodel (Blockbench JSON), .glb (glTF 2.0 binary with NearestFilter texture & bone hierarchy), png_atlas, and/or figura_bundle formats.',
      inputSchema: {
        projectName: z.string().min(1),
        formats: z
          .array(z.enum(['bbmodel', 'glb', 'png_atlas', 'figura_bundle']))
          .min(1),
        outputDir: z.string().optional(),
      },
    },
    async (args) => {
      try {
        return okJson(handleExportAsset(store, args) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'seed_steampunk_man',
    {
      title: 'Seed Steampunk Man Showcase',
      description:
        'Build the flagship 2-block Steampunk Man (goggles, cap, vest, leather apron, strapped boots, steam backpack, blacksmith hammer, glowing amber bottle) through the MCP pipeline, validate it, and export .bbmodel, .glb, png_atlas, and figura_bundle.',
      inputSchema: {
        projectName: z.string().optional().default('steampunk_man'),
        outputDir: z.string().optional(),
        exportFiles: z.boolean().optional().default(true),
      },
    },
    async (args) => {
      try {
        const res = await buildSteampunkMan(store, args);
        return okJson(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );
}
