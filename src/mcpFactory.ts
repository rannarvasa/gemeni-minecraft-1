import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WorkspaceStore } from './store/workspaceStore.ts';
import { registerAllTools } from './tools/index.ts';
import { registerAllResources } from './resources/index.ts';
import { registerAllPrompts } from './prompts/index.ts';

export const SERVER_NAME = 'voxelcraft-builder-mcp';
export const SERVER_VERSION = '1.0.0';

export const REGISTERED_TOOL_NAMES = [
  'create_character_base',
  'create_object_project',
  'edit_geometry',
  'paint_texture',
  'inspect_project',
  'render_preview',
  'validate_asset',
  'export_asset',
  'seed_steampunk_man',
] as const;

export const REGISTERED_RESOURCE_URIS = [
  'asset://workspace/list',
  'asset://specs/humanoid-rig',
] as const;

export const REGISTERED_PROMPT_NAMES = [
  'build-character',
  'build-object',
] as const;

/**
 * Instantiates a fresh McpServer wired to the shared WorkspaceStore.
 */
export function createVoxelcraftMcpServer(store: WorkspaceStore): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
    },
  );

  registerAllTools(server, store);
  registerAllResources(server, store);
  registerAllPrompts(server);

  return server;
}
