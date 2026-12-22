import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { WorkspaceStore } from './store/workspaceStore.ts';
import {
  createVoxelcraftMcpServer,
  REGISTERED_PROMPT_NAMES,
  REGISTERED_RESOURCE_URIS,
  REGISTERED_TOOL_NAMES,
  SERVER_NAME,
  SERVER_VERSION,
} from './mcpFactory.ts';

interface CliOptions {
  transport: 'stdio' | 'http';
  port: number;
  host: string;
  workspace?: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  let transport: 'stdio' | 'http' =
    process.env.MCP_TRANSPORT === 'stdio' ? 'stdio' : 'http';
  let port = Number(process.env.PORT || 3000);
  let host = process.env.HOST || '0.0.0.0';
  let workspace: string | undefined = process.env.WORKSPACE_DIR || undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--stdio') {
      transport = 'stdio';
    } else if (arg === '--http') {
      transport = 'http';
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        port = parsed;
      }
    } else if (arg === '--host' && argv[i + 1]) {
      host = argv[++i];
    } else if (arg === '--workspace' && argv[i + 1]) {
      workspace = argv[++i];
    }
  }

  return { transport, port, host, workspace };
}

async function startStdioServer(store: WorkspaceStore): Promise<void> {
  const server = createVoxelcraftMcpServer(store);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Write diagnostics exclusively to stderr so stdio JSON-RPC remains clean.
  console.error(
    `[${SERVER_NAME}] stdio transport active (workspace=${store.getWorkspaceDir()})`,
  );
}

interface HttpSessionEntry {
  transport: StreamableHTTPServerTransport;
  closeServer: () => Promise<void>;
}

async function startHttpServer(
  store: WorkspaceStore,
  host: string,
  port: number,
): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  const sessions = new Map<string, HttpSessionEntry>();

  // Expose minimal JSON metadata (no frontend UI).
  app.get('/', (_req: Request, res: Response) => {
    res.json({
      name: SERVER_NAME,
      version: SERVER_VERSION,
      transport: 'streamable-http',
      mcpEndpoint: '/mcp',
      workspaceDir: store.getWorkspaceDir(),
      projects: store.list(),
      tools: REGISTERED_TOOL_NAMES,
      resources: REGISTERED_RESOURCE_URIS,
      prompts: REGISTERED_PROMPT_NAMES,
      activeSessions: sessions.size,
    });
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      name: SERVER_NAME,
      version: SERVER_VERSION,
      activeSessions: sessions.size,
      projectCount: store.list().length,
    });
  });

  // Streamable HTTP MCP endpoint supporting both stateful sessions & initialization.
  app.post('/mcp', async (req: Request, res: Response) => {
    try {
      const sessionIdHeader = req.headers['mcp-session-id'];
      const sessionId = Array.isArray(sessionIdHeader)
        ? sessionIdHeader[0]
        : sessionIdHeader;

      let entry: HttpSessionEntry | undefined;

      if (sessionId && sessions.has(sessionId)) {
        entry = sessions.get(sessionId);
      } else if (!sessionId && isInitializeRequest(req.body)) {
        const mcpServer = createVoxelcraftMcpServer(store);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            sessions.set(sid, {
              transport,
              closeServer: () => mcpServer.close(),
            });
          },
        });

        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid) sessions.delete(sid);
        };

        await mcpServer.connect(transport);
        entry = {
          transport,
          closeServer: () => mcpServer.close(),
        };
      } else if (sessionId && !sessions.has(sessionId)) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Session not found' },
          id: null,
        });
        return;
      } else {
        res.status(400).json({
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: 'Bad Request: missing mcp-session-id header for non-initialization request.',
          },
          id: null,
        });
        return;
      }

      if (entry) {
        await entry.transport.handleRequest(req, res, req.body);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${SERVER_NAME}] POST /mcp error:`, message);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        });
      }
    }
  });

  app.get('/mcp', async (req: Request, res: Response) => {
    const sessionIdHeader = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(sessionIdHeader)
      ? sessionIdHeader[0]
      : sessionIdHeader;
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Invalid or missing mcp-session-id header.' },
        id: null,
      });
      return;
    }
    const entry = sessions.get(sessionId)!;
    await entry.transport.handleRequest(req, res);
  });

  app.delete('/mcp', async (req: Request, res: Response) => {
    const sessionIdHeader = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(sessionIdHeader)
      ? sessionIdHeader[0]
      : sessionIdHeader;
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(404).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Session not found' },
        id: null,
      });
      return;
    }
    const entry = sessions.get(sessionId)!;
    await entry.transport.handleRequest(req, res);
    sessions.delete(sessionId);
    await entry.closeServer().catch(() => {});
  });

  const httpServer = app.listen(port, host, () => {
    console.error(
      `[${SERVER_NAME}] Streamable HTTP MCP listening on http://${host}:${port}/mcp (workspace=${store.getWorkspaceDir()})`,
    );
  });

  const shutdown = async () => {
    console.error(`[${SERVER_NAME}] shutting down...`);
    for (const [sid, entry] of sessions.entries()) {
      await entry.closeServer().catch(() => {});
      sessions.delete(sid);
    }
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  const store = new WorkspaceStore(opts.workspace);
  if (opts.transport === 'stdio') {
    await startStdioServer(store);
  } else {
    await startHttpServer(store, opts.host, opts.port);
  }
}

main().catch((err) => {
  console.error(`[${SERVER_NAME}] Fatal startup error:`, err);
  process.exit(1);
});
