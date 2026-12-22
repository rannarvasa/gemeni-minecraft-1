import fs from 'node:fs';
import path from 'node:path';
import type { ProjectData, ProjectSnapshot } from '../types/project.ts';
import { resolveSafeChild, sanitizeIdentifier } from './pathGuard.ts';

export interface ProjectSummary {
  projectName: string;
  kind: 'character' | 'object';
  revision: number;
  updatedAt: string;
  cuboidCount: number;
  groupCount: number;
  textureSize: string;
  snapshotCount: number;
}

const MAX_UNDO_HISTORY = 30;

export class WorkspaceStore {
  private readonly workspaceDir: string;
  private readonly projects = new Map<string, ProjectData>();
  private readonly history = new Map<string, ProjectSnapshot[]>();

  constructor(workspaceDir?: string) {
    this.workspaceDir = path.resolve(
      workspaceDir || process.env.WORKSPACE_DIR || path.join(process.cwd(), '.voxelcraft-workspace'),
    );
    this.ensureDir();
    this.loadFromDisk();
  }

  getWorkspaceDir(): string {
    return this.workspaceDir;
  }

  private ensureDir(): void {
    fs.mkdirSync(this.workspaceDir, { recursive: true });
  }

  private projectFilePath(projectName: string): string {
    const safe = sanitizeIdentifier(projectName);
    return resolveSafeChild(this.workspaceDir, `${safe}.project.json`);
  }

  private historyFilePath(projectName: string): string {
    const safe = sanitizeIdentifier(projectName);
    return resolveSafeChild(this.workspaceDir, `${safe}.history.json`);
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.workspaceDir)) return;
    const files = fs.readdirSync(this.workspaceDir);
    for (const file of files) {
      if (!file.endsWith('.project.json')) continue;
      try {
        const fullPath = resolveSafeChild(this.workspaceDir, file);
        const raw = fs.readFileSync(fullPath, 'utf8');
        const parsed = JSON.parse(raw) as ProjectData;
        if (parsed?.meta?.projectName) {
          this.projects.set(parsed.meta.projectName, parsed);
          const histPath = this.historyFilePath(parsed.meta.projectName);
          if (fs.existsSync(histPath)) {
            try {
              const histRaw = fs.readFileSync(histPath, 'utf8');
              const histParsed = JSON.parse(histRaw) as ProjectSnapshot[];
              if (Array.isArray(histParsed)) {
                this.history.set(parsed.meta.projectName, histParsed);
              }
            } catch {
              // Ignore malformed history snapshots; primary project remains intact.
            }
          }
        }
      } catch {
        // Skip unreadable entries during workspace scan.
      }
    }
  }

  private persist(projectName: string): void {
    const data = this.projects.get(projectName);
    if (!data) return;
    this.ensureDir();
    const target = this.projectFilePath(projectName);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, target);

    const hist = this.history.get(projectName);
    if (hist) {
      const hTarget = this.historyFilePath(projectName);
      const hTmp = `${hTarget}.tmp`;
      fs.writeFileSync(hTmp, JSON.stringify(hist), 'utf8');
      fs.renameSync(hTmp, hTarget);
    }
  }

  has(projectName: string): boolean {
    const safe = sanitizeIdentifier(projectName);
    return this.projects.has(safe);
  }

  get(projectName: string): ProjectData {
    const safe = sanitizeIdentifier(projectName);
    const data = this.projects.get(safe);
    if (!data) {
      const available = Array.from(this.projects.keys());
      throw new Error(
        `Project "${safe}" not found in workspace. Available projects: ${available.length ? available.join(', ') : '(none)'}.`,
      );
    }
    return structuredClone(data);
  }

  save(data: ProjectData, note: string, recordSnapshot = true): ProjectData {
    const safe = sanitizeIdentifier(data.meta.projectName);
    const existing = this.projects.get(safe);
    if (recordSnapshot && existing) {
      const stack = this.history.get(safe) ?? [];
      stack.push({
        revision: existing.meta.revision,
        timestamp: existing.meta.updatedAt,
        note,
        data: structuredClone(existing),
      });
      if (stack.length > MAX_UNDO_HISTORY) {
        stack.splice(0, stack.length - MAX_UNDO_HISTORY);
      }
      this.history.set(safe, stack);
    }
    const next = structuredClone(data);
    next.meta.projectName = safe;
    next.meta.revision = existing ? existing.meta.revision + 1 : Math.max(1, next.meta.revision || 1);
    next.meta.updatedAt = new Date().toISOString();
    this.projects.set(safe, next);
    this.persist(safe);
    return structuredClone(next);
  }

  undo(projectName: string): ProjectData {
    const safe = sanitizeIdentifier(projectName);
    const stack = this.history.get(safe);
    if (!stack || stack.length === 0) {
      throw new Error(`No undo snapshots available for project "${safe}".`);
    }
    const prev = stack.pop()!;
    this.projects.set(safe, structuredClone(prev.data));
    this.persist(safe);
    return structuredClone(prev.data);
  }

  getHistoryCount(projectName: string): number {
    const safe = sanitizeIdentifier(projectName);
    return (this.history.get(safe) ?? []).length;
  }

  list(): ProjectSummary[] {
    return Array.from(this.projects.values())
      .map((p) => ({
        projectName: p.meta.projectName,
        kind: p.meta.kind,
        revision: p.meta.revision,
        updatedAt: p.meta.updatedAt,
        cuboidCount: p.elements.length,
        groupCount: p.groups.length,
        textureSize: `${p.resolution.width}x${p.resolution.height}`,
        snapshotCount: (this.history.get(p.meta.projectName) ?? []).length,
      }))
      .sort((a, b) => a.projectName.localeCompare(b.projectName));
  }

  delete(projectName: string): boolean {
    const safe = sanitizeIdentifier(projectName);
    const existed = this.projects.delete(safe);
    this.history.delete(safe);
    if (existed) {
      const pFile = this.projectFilePath(safe);
      const hFile = this.historyFilePath(safe);
      if (fs.existsSync(pFile)) fs.unlinkSync(pFile);
      if (fs.existsSync(hFile)) fs.unlinkSync(hFile);
    }
    return existed;
  }
}
