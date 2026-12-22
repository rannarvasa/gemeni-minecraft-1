import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WorkspaceStore } from '../store/workspaceStore.ts';
import { HUMANOID_RIG_SPEC } from '../geometry/humanoidRig.ts';

export function registerAllResources(server: McpServer, store: WorkspaceStore): void {
  server.registerResource(
    'workspace-list',
    'asset://workspace/list',
    {
      title: 'Workspace Project List',
      description: 'Lists all 3D character and object projects currently stored in the workspace.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              workspaceDir: store.getWorkspaceDir(),
              projects: store.list(),
            },
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.registerResource(
    'humanoid-rig-spec',
    'asset://specs/humanoid-rig',
    {
      title: '2-Block Humanoid Rig Specification',
      description:
        'Exact bone coordinates, pivot heights, ParentType markers, and pixel dimensions for the 2-block Steampunk-grade humanoid standard.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(HUMANOID_RIG_SPEC, null, 2),
        },
      ],
    }),
  );
}
