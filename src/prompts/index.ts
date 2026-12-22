import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export function registerAllPrompts(server: McpServer): void {
  server.registerPrompt(
    'build-character',
    {
      title: 'Build Rigged 2-Block Character',
      description:
        'Step-by-step workflow guiding an AI agent to construct, texture, visually verify, validate, and export a 2-block rigged humanoid character.',
      argsSchema: {
        projectName: z.string().describe('Target project name (e.g., clockwork_inventor).'),
        stylePreset: z
          .enum(['steampunk', 'medieval', 'sci-fi', 'blank'])
          .optional()
          .describe('Starter style preset.'),
        concept: z.string().describe('Character concept, outfit layers, and held props.'),
      },
    },
    async (args) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Build a rigged 2-block (32 Blockbench unit) character named "${args.projectName}" (${args.stylePreset ?? 'steampunk'} preset) matching: ${args.concept}.`,
              '',
              'Follow this exact pipeline:',
              '1. Read `asset://specs/humanoid-rig` to confirm exact bone coordinates and pivot heights.',
              `2. Call \`create_character_base\` with projectName="${args.projectName}", resolution=32, and appropriate includeLayers.`,
              '3. Call `edit_geometry` in atomic batches to sculpt layered hair, headwear/goggles, armor/vest/apron, boots, backpack, and props mounted to RightItemPivot / LeftItemPivot. Use `duplicate_mirror` along X for symmetry.',
              '4. Call `paint_texture` (`procedural_palette` and/or `pixel_ops`) to sharpen eyes, buckles, seams, glass highlights, and metal rivets.',
              '5. Call `render_preview` for ["front", "back", "left", "right", "iso"] and visually inspect silhouettes, proportions, and clipping. Fix defects via `edit_geometry` and re-render.',
              '6. Call `validate_asset` with target="both" and fix every error/warning (target 1,200–2,500 triangles, <100 KB gzipped .bbmodel, zero UV overlaps).',
              '7. Call `export_asset` with formats=["bbmodel", "glb", "png_atlas", "figura_bundle"].',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'build-object',
    {
      title: 'Build Standalone 3D Object / Prop',
      description:
        'Step-by-step workflow guiding an AI agent to construct, texture, visually verify, validate, and export a standalone 3D prop, weapon, furniture, or architecture asset.',
      argsSchema: {
        projectName: z.string().describe('Target project name (e.g., brass_lantern).'),
        category: z
          .enum(['prop', 'weapon', 'furniture', 'creature', 'architecture', 'custom'])
          .describe('Object category.'),
        description: z.string().describe('Shape, proportions, materials, and attachment sockets.'),
      },
    },
    async (args) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Build a standalone ${args.category} 3D object named "${args.projectName}": ${args.description}.`,
              '',
              'Follow this exact pipeline:',
              `1. Call \`create_object_project\` with projectName="${args.projectName}", category="${args.category}", accurate boundingSize in Blockbench units (16 = 1 block), and proper pivotMode ("handle" for weapons/tools, "bottom_center" for props/furniture, "center" for floating items).`,
              '2. Call `edit_geometry` to construct crisp multi-part cuboid silhouettes, sub-groups for movable parts (lids, gears, wheels), and optional attachment socket tags.',
              '3. Call `paint_texture` (`procedural_palette` and/or `pixel_ops`) for crisp nearest-neighbor pixel detail.',
              '4. Call `render_preview` for ["front", "right", "iso"] (with showWireframe=true if checking pivots) and refine proportions.',
              '5. Call `validate_asset` with target="animation_studio" to verify zero UV overlaps and clean pivots.',
              '6. Call `export_asset` with formats=["bbmodel", "glb", "png_atlas"].',
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
