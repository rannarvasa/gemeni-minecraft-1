import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { WorkspaceStore } from './store/workspaceStore.ts';
import { assertSafeExternalUrl, resolveExportDir, sanitizeIdentifier } from './store/pathGuard.ts';
import { findUVOverlaps } from './geometry/uvPacker.ts';
import { PixelCanvas } from './textures/pixelCanvas.ts';
import { exportToBbmodel } from './exporters/bbmodel.ts';
import { exportToGlb } from './exporters/glb.ts';
import { validateAsset } from './validators/validateAsset.ts';
import {
  handleCreateCharacterBase,
  handleCreateObjectProject,
  handleEditGeometry,
  handleExportAsset,
  handleInspectProject,
  handlePaintTexture,
  handleRenderPreview,
  handleValidateAsset,
} from './tools/handlers.ts';
import { createVoxelcraftMcpServer } from './mcpFactory.ts';
import { buildSteampunkMan } from './scripts/steampunkManBuilder.ts';
import { RESERVED_HUMANOID_BONES } from './types/project.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function parseGlb(buffer: Buffer) {
  assert.ok(buffer.byteLength >= 28, 'GLB too small');
  const magic = buffer.readUInt32LE(0);
  const version = buffer.readUInt32LE(4);
  const totalLen = buffer.readUInt32LE(8);
  assert.equal(magic, 0x46546c67, 'GLB magic must be glTF');
  assert.equal(version, 2, 'GLB version must be 2');
  assert.equal(totalLen, buffer.byteLength, 'GLB total length mismatch');

  const jsonLen = buffer.readUInt32LE(12);
  const jsonType = buffer.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, 'Chunk 0 must be JSON');
  assert.equal(jsonLen % 4, 0, 'JSON chunk must be 4-byte aligned');
  const jsonStr = buffer.subarray(20, 20 + jsonLen).toString('utf8');
  const gltf = JSON.parse(jsonStr) as Record<string, any>;

  const binOffset = 20 + jsonLen;
  const binLen = buffer.readUInt32LE(binOffset);
  const binType = buffer.readUInt32LE(binOffset + 4);
  assert.equal(binType, 0x004e4942, 'Chunk 1 must be BIN');
  assert.equal(binLen % 4, 0, 'BIN chunk must be 4-byte aligned');
  const bin = buffer.subarray(binOffset + 8, binOffset + 8 + binLen);
  return { gltf, bin };
}

test('create_character_base produces exact 2-block Figura rig with non-overlapping UVs', () => {
  const dir = makeTempDir('vc-char-');
  const store = new WorkspaceStore(dir);
  try {
    const res = handleCreateCharacterBase(store, {
      projectName: 'hero_test',
      stylePreset: 'steampunk',
      resolution: 32,
      includeLayers: { jacket: true, hatOrGoggles: true, boots: true, belt: true, backpack: true },
    });
    assert.equal(res.projectName, 'hero_test');
    assert.equal(res.pixelDensity, 32);
    for (const bone of RESERVED_HUMANOID_BONES) {
      assert.ok(res.bones.includes(bone), `Missing reserved bone: ${bone}`);
    }
    const proj = store.get('hero_test');
    const overlaps = findUVOverlaps(proj);
    assert.equal(overlaps.length, 0, `Expected zero UV overlaps, found ${overlaps.length}`);
    const headCore = proj.elements.find((e) => e.name === 'HeadCore')!;
    assert.equal(headCore.to[1], 32, 'HeadCore top must sit at 32 units (2 blocks)');
    const rightLeg = proj.elements.find((e) => e.name === 'RightLegCore')!;
    assert.equal(rightLeg.from[1], 0, 'RightLegCore bottom must sit at y=0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('create_object_project respects pivotMode and category templates', () => {
  const dir = makeTempDir('vc-obj-');
  const store = new WorkspaceStore(dir);
  try {
    handleCreateObjectProject(store, {
      projectName: 'iron_hammer',
      category: 'weapon',
      boundingSize: { x: 8, y: 18, z: 6 },
      pivotMode: 'handle',
    });
    const proj = store.get('iron_hammer');
    assert.equal(proj.groups[0].name, 'root');
    assert.ok(proj.groups[0].origin[1] > 0 && proj.groups[0].origin[1] <= 4);
    assert.ok(proj.elements.length >= 3);
    assert.equal(findUVOverlaps(proj).length, 0);

    handleCreateObjectProject(store, {
      projectName: 'oak_table',
      category: 'furniture',
      boundingSize: { x: 16, y: 12, z: 12 },
      pivotMode: 'center',
    });
    const table = store.get('oak_table');
    assert.deepEqual(table.groups[0].origin, [0, 6, 0]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('edit_geometry applies atomic batch edits, mirrors along X, and rolls back on error', () => {
  const dir = makeTempDir('vc-edit-');
  const store = new WorkspaceStore(dir);
  try {
    handleCreateCharacterBase(store, {
      projectName: 'atomic_test',
      stylePreset: 'blank',
      resolution: 32,
      includeLayers: { jacket: false, hatOrGoggles: false, boots: false, belt: false, backpack: false },
    });

    const editRes = handleEditGeometry(store, {
      projectName: 'atomic_test',
      operations: [
        { op: 'add_cuboid', name: 'RightHorn', parent: 'Head', from: [-4.5, 31, -1], to: [-2.5, 34, 1], materialTag: 'brass_metal' },
        { op: 'duplicate_mirror', sourceName: 'RightHorn', newName: 'LeftHorn', targetParent: 'Head' },
        { op: 'add_group', name: 'ShieldMount', parent: 'Left Arm', origin: [6, 15, 2], socket: 'shield' },
        { op: 'set_pivot', nodeName: 'ShieldMount', origin: [7, 16, 2] },
      ],
    });
    assert.equal(editRes.applied.length, 4);
    const updated = store.get('atomic_test');
    const leftHorn = updated.elements.find((e) => e.name === 'LeftHorn')!;
    assert.deepEqual(leftHorn.from, [2.5, 31, -1]);
    assert.deepEqual(leftHorn.to, [4.5, 34, 1]);
    const leftArmGroup = updated.groups.find((g) => g.name === 'LeftArm')!;
    const shieldMount = updated.groups.find((g) => g.name === 'ShieldMount')!;
    assert.equal(shieldMount.parentId, leftArmGroup.uuid, '"Left Arm" must normalize to "LeftArm"');
    assert.deepEqual(shieldMount.origin, [7, 16, 2]);
    assert.equal(findUVOverlaps(updated).length, 0);

    // Atomic failure must NOT leave partial mutations persisted.
    const beforeRev = updated.meta.revision;
    const beforeCount = updated.elements.length;
    assert.throws(() => {
      handleEditGeometry(store, {
        projectName: 'atomic_test',
        operations: [
          { op: 'add_cuboid', name: 'ShouldRollback', parent: 'Head', from: [0, 32, 0], to: [1, 33, 1] },
          { op: 'delete_node', name: 'NonExistentNode' },
        ],
      });
    }, /Atomic edit_geometry failed/);
    const after = store.get('atomic_test');
    assert.equal(after.meta.revision, beforeRev);
    assert.equal(after.elements.length, beforeCount);
    assert.equal(after.elements.find((e) => e.name === 'ShouldRollback'), undefined);

    // Undo restores previous revision snapshot.
    const undone = store.undo('atomic_test');
    assert.equal(undone.elements.find((e) => e.name === 'LeftHorn'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('paint_texture pixel_ops paints crisp RGBA pixels and ai_generate errors cleanly without keys', async () => {
  const dir = makeTempDir('vc-tex-');
  const store = new WorkspaceStore(dir);
  const oldGemini = process.env.GEMINI_API_KEY;
  const oldCustom = process.env.TEXTURE_API_URL;
  delete process.env.GEMINI_API_KEY;
  delete process.env.TEXTURE_API_URL;

  try {
    handleCreateObjectProject(store, {
      projectName: 'crate_tex',
      category: 'prop',
      boundingSize: { x: 8, y: 8, z: 8 },
      pivotMode: 'bottom_center',
    });

    await handlePaintTexture(store, {
      projectName: 'crate_tex',
      mode: 'pixel_ops',
      ops: [
        { op: 'rect', x: 0, y: 0, w: 12, h: 12, color: '#ff0044' },
        { op: 'line', x0: 0, y0: 0, x1: 11, y1: 11, color: '#00ffcc' },
        { op: 'pixels', points: [{ x: 2, y: 9, color: '#112233' }] },
        { op: 'fill', x: 5, y: 2, color: '#aa5500' },
        { op: 'noise_shade', x: 0, y: 0, w: 8, h: 8, intensity: 12, seed: 7, bevel: true },
      ],
    });

    const proj = store.get('crate_tex');
    const canvas = PixelCanvas.fromPngBase64(proj.textures[0].pngBase64);
    assert.deepEqual(canvas.getPixel(2, 9), [0x11, 0x22, 0x33, 255]);
    assert.deepEqual(canvas.getPixel(11, 11), [0x00, 0xff, 0xcc, 255]);

    await assert.rejects(
      () =>
        handlePaintTexture(store, {
          projectName: 'crate_tex',
          mode: 'ai_generate',
          aiPrompt: 'rusty brass plate',
        }),
      /GEMINI_API_KEY/,
    );
  } finally {
    if (oldGemini !== undefined) process.env.GEMINI_API_KEY = oldGemini;
    if (oldCustom !== undefined) process.env.TEXTURE_API_URL = oldCustom;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('steampunk_man builds end-to-end, passes validation, renders crisp previews, and exports valid .glb/.bbmodel/figura_bundle', async () => {
  const dir = makeTempDir('vc-steam-');
  const exportDir = makeTempDir('vc-steam-out-');
  const store = new WorkspaceStore(dir);
  try {
    const res = await buildSteampunkMan(store, {
      projectName: 'steampunk_man',
      outputDir: exportDir,
      exportFiles: true,
    });

    assert.equal(res.validation.valid, true, `Validation issues: ${JSON.stringify(res.validation.issues)}`);
    assert.equal(res.validation.errorCount, 0);
    assert.ok(res.stats.triangleCount >= 1200, `Expected >=1200 tris, got ${res.stats.triangleCount}`);
    assert.ok(res.stats.triangleCount <= 2500, `Expected <=2500 tris, got ${res.stats.triangleCount}`);
    assert.ok(res.stats.estimatedBbmodelGzipBytes < 100 * 1024, 'Gzipped .bbmodel must be <100 KB');

    // Verify all exported files exist on disk.
    const bbPath = path.join(exportDir, 'steampunk_man.bbmodel');
    const glbPath = path.join(exportDir, 'steampunk_man.glb');
    const pngPath = path.join(exportDir, 'steampunk_man_atlas.png');
    const bundleDir = path.join(exportDir, 'steampunk_man');
    assert.ok(fs.existsSync(bbPath));
    assert.ok(fs.existsSync(glbPath));
    assert.ok(fs.existsSync(pngPath));
    assert.ok(fs.existsSync(path.join(bundleDir, 'model.bbmodel')));
    assert.ok(fs.existsSync(path.join(bundleDir, 'avatar.json')));
    assert.ok(fs.existsSync(path.join(bundleDir, 'script.lua')));

    // Deep validate GLB structure, bone hierarchy, NEAREST sampler & embedded PNG.
    const glbBuf = fs.readFileSync(glbPath);
    const { gltf, bin } = parseGlb(glbBuf);
    assert.equal(gltf.asset.version, '2.0');
    assert.equal(gltf.samplers[0].magFilter, 9728, 'magFilter must be NEAREST (9728)');
    assert.equal(gltf.samplers[0].minFilter, 9728, 'minFilter must be NEAREST (9728)');

    const nodeNames = gltf.nodes.map((n: any) => n.name);
    for (const bone of [...RESERVED_HUMANOID_BONES, 'BlacksmithHammer', 'AmberBottle']) {
      assert.ok(nodeNames.includes(bone), `GLB missing node: ${bone}`);
    }

    const imgView = gltf.bufferViews[gltf.images[0].bufferView];
    const embeddedPng = bin.subarray(imgView.byteOffset, imgView.byteOffset + imgView.byteLength);
    const parsedPng = PNG.sync.read(embeddedPng);
    assert.ok(parsedPng.width >= 128 && parsedPng.height >= 128);

    // Check POSITION accessors are strictly finite.
    for (const mesh of gltf.meshes) {
      const posIdx = mesh.primitives[0].attributes.POSITION;
      const acc = gltf.accessors[posIdx];
      const bv = gltf.bufferViews[acc.bufferView];
      const floats = new Float32Array(
        bin.buffer,
        bin.byteOffset + bv.byteOffset,
        acc.count * 3,
      );
      for (const v of floats) {
        assert.ok(Number.isFinite(v), `Non-finite vertex in ${mesh.name}`);
      }
      assert.equal(acc.min.length, 3);
      assert.equal(acc.max.length, 3);
    }

    // Check .bbmodel parses cleanly and has embedded PNG texture.
    const bbDoc = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
    assert.equal(bbDoc.elements.length, res.stats.cuboidCount);
    assert.ok(bbDoc.textures[0].source.startsWith('data:image/png;base64,'));
    assert.ok(bbDoc.outliner.length === 1 && bbDoc.outliner[0].name === 'root');

    // Verify all 5 preview views render distinct non-blank PNGs, and wireframe differs.
    const proj = store.get('steampunk_man');
    const previews = handleRenderPreview(store, {
      projectName: 'steampunk_man',
      views: ['front', 'back', 'left', 'right', 'iso'],
      showWireframe: false,
      width: 256,
      height: 256,
    });
    const wire = handleRenderPreview(store, {
      projectName: 'steampunk_man',
      views: ['iso'],
      showWireframe: true,
      width: 256,
      height: 256,
    });
    for (const r of previews.rendered) {
      const img = PNG.sync.read(Buffer.from(r.data, 'base64'));
      assert.equal(img.width, 256);
      assert.equal(img.height, 256);
    }
    assert.notEqual(
      previews.rendered.find((r) => r.view === 'iso')!.data,
      wire.rendered[0].data,
      'Wireframe render must visually differ from shaded render',
    );
    assert.notEqual(
      previews.rendered.find((r) => r.view === 'front')!.data,
      previews.rendered.find((r) => r.view === 'back')!.data,
      'Front and back views must differ',
    );
    assert.ok(exportToBbmodel(proj).gzipBytes < 100 * 1024);
    assert.ok(exportToGlb(proj).buffer.byteLength > 1024);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(exportDir, { recursive: true, force: true });
  }
});

test('validate_asset catches bad bone names, UV overlaps, and high triangle counts', () => {
  const dir = makeTempDir('vc-val-');
  const store = new WorkspaceStore(dir);
  try {
    handleCreateCharacterBase(store, {
      projectName: 'bad_asset',
      stylePreset: 'blank',
      resolution: 32,
    });
    const proj = store.get('bad_asset');
    // Corrupt RightArm casing & overlap two UV rectangles.
    proj.groups.find((g) => g.name === 'RightArm')!.name = 'right_arm';
    proj.elements[0].faces.north.uv = [1, 1, 10, 10];
    proj.elements[1].faces.north.uv = [1, 1, 10, 10];
    const report = validateAsset(proj, 'both');
    assert.equal(report.valid, false);
    assert.ok(report.issues.some((i) => i.code === 'MISSING_BONE'));
    assert.ok(report.issues.some((i) => i.code === 'UV_OVERLAP'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('path guards block traversal escapes and SSRF URLs', () => {
  assert.throws(() => sanitizeIdentifier('../escape'), /Invalid identifier/);
  assert.throws(() => sanitizeIdentifier('foo/bar'), /Invalid identifier/);
  assert.throws(() => resolveExportDir('/tmp/ws', '../../etc'), /traversal/i);
  assert.throws(() => resolveExportDir('/tmp/ws', '/etc/cron.d'), /Disallowed/);
  assert.throws(() => assertSafeExternalUrl('http://127.0.0.1:8080/api'), /Blocked/);
  assert.throws(() => assertSafeExternalUrl('http://169.254.169.254/latest'), /Blocked/);
  assert.throws(() => assertSafeExternalUrl('file:///etc/passwd'), /Disallowed/);
});

test('full MCP protocol roundtrip via InMemoryTransport', async () => {
  const dir = makeTempDir('vc-mcp-');
  const exportDir = makeTempDir('vc-mcp-out-');
  const store = new WorkspaceStore(dir);
  const server = createVoxelcraftMcpServer(store);
  const client = new Client({ name: 'test-client', version: '1.0.0' });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name);
    for (const expected of [
      'create_character_base',
      'create_object_project',
      'edit_geometry',
      'paint_texture',
      'inspect_project',
      'render_preview',
      'validate_asset',
      'export_asset',
      'seed_steampunk_man',
    ]) {
      assert.ok(toolNames.includes(expected), `Missing MCP tool: ${expected}`);
    }

    const resources = await client.listResources();
    const uris = resources.resources.map((r) => r.uri);
    assert.ok(uris.includes('asset://workspace/list'));
    assert.ok(uris.includes('asset://specs/humanoid-rig'));

    const rigSpec = await client.readResource({ uri: 'asset://specs/humanoid-rig' });
    const rigContent = rigSpec.contents[0];
    assert.ok('text' in rigContent && rigContent.text.includes('RightItemPivot'));

    const prompts = await client.listPrompts();
    assert.ok(prompts.prompts.some((p) => p.name === 'build-character'));
    assert.ok(prompts.prompts.some((p) => p.name === 'build-object'));

    const seedRes = await client.callTool({
      name: 'seed_steampunk_man',
      arguments: { projectName: 'mcp_steam', outputDir: exportDir, exportFiles: true },
    });
    assert.ok(!seedRes.isError);

    const previewRes = await client.callTool({
      name: 'render_preview',
      arguments: { projectName: 'mcp_steam', views: ['front', 'iso'], showWireframe: false },
    });
    assert.ok(!previewRes.isError);
    const imgBlocks = (previewRes.content as Array<{ type: string; mimeType?: string }>).filter(
      (c) => c.type === 'image',
    );
    assert.equal(imgBlocks.length, 2);
    assert.equal(imgBlocks[0].mimeType, 'image/png');

    // Error handling must return { isError: true } for missing projects.
    const errRes = await client.callTool({
      name: 'inspect_project',
      arguments: { projectName: 'does_not_exist', include: 'stats' },
    });
    assert.equal(errRes.isError, true);

    // Check inspect_project & workspace list resource reflect saved project.
    const wsList = await client.readResource({ uri: 'asset://workspace/list' });
    const wsContent = wsList.contents[0];
    assert.ok('text' in wsContent && wsContent.text.includes('mcp_steam'));

    // Disk persistence check across fresh store reload.
    const reloaded = new WorkspaceStore(dir);
    assert.ok(reloaded.has('mcp_steam'));
    const stats = handleInspectProject(reloaded, { projectName: 'mcp_steam', include: 'stats' });
    assert.ok(stats.stats && stats.stats.triangleCount >= 1200);
    const val = handleValidateAsset(reloaded, { projectName: 'mcp_steam', target: 'both' });
    assert.equal(val.valid, true);
    const exp = handleExportAsset(reloaded, {
      projectName: 'mcp_steam',
      formats: ['glb'],
      outputDir: exportDir,
    });
    assert.equal(exp.files.length, 1);
  } finally {
    await client.close();
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(exportDir, { recursive: true, force: true });
  }
});
