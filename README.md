# voxelcraft-builder-mcp

Production-ready Model Context Protocol (MCP) server for constructing, rigging, pixel-texturing, validating, and exporting low-poly 3D characters and standalone props/objects directly to `.bbmodel`, `.glb`, `png_atlas`, and Minecraft Figura avatar bundles.

No frontend UI or animation keyframe editor is included — every tool outputs studio-ready rigged geometry, crisp nearest-neighbor pixel art, validation reports, and disk artifacts.

## Commands

```bash
npm run build        # Bundle server & seed script to dist/
npm run start        # Start Streamable HTTP MCP server on port 3000 (/mcp)
npm run start:stdio  # Start stdio MCP server for Claude Desktop / Cursor
npm run seed         # Build, validate, preview & export the 2-block Steampunk Man
npm test             # Run unit & end-to-end MCP test suite
npm run lint         # Typecheck server source with tsconfig.server.json
```

CLI options:
- `--stdio` / `--http` (or `MCP_TRANSPORT=stdio|http`)
- `--port <number>` (default `3000`, or `PORT`)
- `--host <host>` (default `0.0.0.0`, or `HOST`)
- `--workspace <path>` (default `./.voxelcraft-workspace`, or `WORKSPACE_DIR`)

## Tools

1. `create_character_base` — 2-block (32-unit) rigged humanoid (`root` -> `Head`, `Body`, `RightArm`, `LeftArm`, `RightLeg`, `LeftLeg`, `RightItemPivot`, `LeftItemPivot`), presets (`steampunk`, `medieval`, `sci-fi`, `blank`), resolution (`32` | `64` | `128`), layered armor/clothing flags.
2. `create_object_project` — Standalone 3D object/prop (`prop`, `weapon`, `furniture`, `creature`, `architecture`, `custom`) with `bottom_center`, `center`, or `handle` root pivot.
3. `edit_geometry` — Atomic batch edits (`add_group`, `add_cuboid`, `update_cuboid`, `delete_node`, `duplicate_mirror`, `attach_group_to_bone`, `set_pivot`) with auto-UV packing and reserved bone name enforcement.
4. `paint_texture` — Crisp nearest-neighbor `pixel_ops` (`rect`, `pixels`, `line`, `fill`, `noise_shade`), `procedural_palette`, and configurable `ai_generate` (Gemini Interactions API or custom HTTP endpoint).
5. `inspect_project` — Returns `outline`, `uv_map`, `stats`, or `full_json`.
6. `render_preview` — Headless pure-TypeScript orthographic/isometric software rasterizer (`front`, `back`, `left`, `right`, `iso`, optional wireframe & pivot markers) returning base64 PNG MCP image content blocks.
7. `validate_asset` — Checks bone hierarchy/naming, pivots, UV overlaps/bounds, triangle budget (>2,500 warning), and gzipped `.bbmodel` size (>100 KB error for Figura).
8. `export_asset` — Writes `.bbmodel`, `.glb` (glTF 2.0 binary with `NEAREST` sampler `9728` and exact bone pivots), `png_atlas`, and/or `figura_bundle` (`model.bbmodel`, `avatar.json`, `script.lua`).
9. `seed_steampunk_man` — Runs the full flagship Steampunk Man pipeline end-to-end.

## Resources & Prompts

- `asset://workspace/list`
- `asset://specs/humanoid-rig`
- `build-character`
- `build-object`

## Client Configuration Snippets

See `mcp-configs.json` for ready-to-copy JSON configs for:
- **Claude Desktop** (stdio)
- **Cursor** (stdio & Streamable HTTP)
- **Custom Streamable HTTP MCP clients** (`http://localhost:3000/mcp`)

## Optional Environment Variables

Copy `.env.example` as needed:
- `WORKSPACE_DIR` — Snapshot directory (default `./.voxelcraft-workspace`)
- `PORT` — HTTP transport port (default `3000`)
- `GEMINI_API_KEY` — Enables `paint_texture` `ai_generate` mode via `@google/genai`
- `TEXTURE_AI_MODEL` — Defaults to `gemini-3.1-flash-lite-image`
- `TEXTURE_API_URL` / `TEXTURE_API_KEY` — Optional custom external pixel-art image endpoint
