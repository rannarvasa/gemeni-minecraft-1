import fs from 'node:fs';
import path from 'node:path';
import { WorkspaceStore } from '../store/workspaceStore.ts';
import { buildSteampunkMan } from './steampunkManBuilder.ts';
import { handleRenderPreview } from '../tools/handlers.ts';

async function main(): Promise<void> {
  const workspaceDir = process.env.WORKSPACE_DIR || path.resolve(process.cwd(), '.voxelcraft-workspace');
  const exportDir = path.resolve(process.cwd(), 'exports');
  const previewDir = path.join(exportDir, 'steampunk_man_previews');

  const store = new WorkspaceStore(workspaceDir);
  const result = await buildSteampunkMan(store, {
    projectName: 'steampunk_man',
    outputDir: exportDir,
    exportFiles: true,
  });

  // Also save preview PNGs to disk for inspection.
  fs.mkdirSync(previewDir, { recursive: true });
  const previews = handleRenderPreview(store, {
    projectName: 'steampunk_man',
    views: ['front', 'back', 'left', 'right', 'iso'],
    showWireframe: false,
    width: 512,
    height: 512,
  });
  for (const r of previews.rendered) {
    fs.writeFileSync(path.join(previewDir, `${r.view}.png`), Buffer.from(r.data, 'base64'));
  }

  console.log(JSON.stringify({
    projectName: result.projectName,
    valid: result.validation.valid,
    errorCount: result.validation.errorCount,
    warningCount: result.validation.warningCount,
    stats: result.stats,
    issues: result.validation.issues,
    exportedFiles: result.exported.files,
    previewDir,
  }, null, 2));

  if (!result.validation.valid) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
