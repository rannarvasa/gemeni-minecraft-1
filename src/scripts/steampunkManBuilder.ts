import { WorkspaceStore } from '../store/workspaceStore.ts';
import type { GeometryOperation } from '../geometry/operations.ts';
import {
  handleCreateCharacterBase,
  handleEditGeometry,
  handleExportAsset,
  handlePaintTexture,
  handleRenderPreview,
  handleValidateAsset,
} from '../tools/handlers.ts';

export interface SeedSteampunkResult {
  projectName: string;
  stats: ReturnType<typeof handleValidateAsset>['stats'];
  validation: ReturnType<typeof handleValidateAsset>;
  exported: ReturnType<typeof handleExportAsset>;
  previewViews: Array<{ view: string; bytes: number }>;
}

/**
 * Builds the flagship 2-block Steampunk Man (goggles, craftsman cap, vest,
 * leather apron, strapped boots, steam backpack, blacksmith hammer, glowing
 * amber bottle) by driving the MCP tool pipeline end-to-end.
 */
export async function buildSteampunkMan(
  store: WorkspaceStore,
  options: {
    projectName?: string;
    outputDir?: string;
    exportFiles?: boolean;
  } = {},
): Promise<SeedSteampunkResult> {
  const projectName = options.projectName ?? 'steampunk_man';

  // 1. Initialize clean 2-block rigged humanoid base at 32 px/block HD density.
  handleCreateCharacterBase(store, {
    projectName,
    stylePreset: 'steampunk',
    resolution: 32,
    includeLayers: {
      jacket: true,
      hatOrGoggles: true,
      boots: true,
      belt: true,
      backpack: true,
    },
  });

  // 2. Layer rich steampunk silhouette, leather apron, backpack details,
  //    goggles micro-hardware, boots, blacksmith hammer, and amber potion bottle.
  const ops: GeometryOperation[] = [
    // --- Sculpted Hair, Mustache & Goggle Micro-Hardware ---
    { op: 'add_cuboid', name: 'HairSideRight', parent: 'Head', from: [-4.25, 25.6, -2.5], to: [-3.9, 29.0, 2.2], materialTag: 'beard_brown' },
    { op: 'duplicate_mirror', sourceName: 'HairSideRight', newName: 'HairSideLeft', targetParent: 'Head' },
    { op: 'add_cuboid', name: 'HairBackLower', parent: 'Head', from: [-3.8, 24.4, -4.3], to: [3.8, 28.0, -3.7], materialTag: 'beard_brown' },
    { op: 'add_cuboid', name: 'MustacheCenter', parent: 'Head', from: [-1.8, 25.0, 3.85], to: [1.8, 26.2, 4.7], materialTag: 'beard_brown' },
    { op: 'add_cuboid', name: 'MustacheCurlRight', parent: 'Head', from: [-3.0, 24.6, 3.65], to: [-1.5, 25.8, 4.65], origin: [-2.2, 25.2, 4.1], rotation: [0, 0, -16], materialTag: 'beard_brown' },
    { op: 'duplicate_mirror', sourceName: 'MustacheCurlRight', newName: 'MustacheCurlLeft', targetParent: 'Head' },
    { op: 'add_cuboid', name: 'ChinBeard', parent: 'Head', from: [-1.3, 23.6, 3.4], to: [1.3, 24.8, 4.45], materialTag: 'beard_brown' },

    // Cap crest & brass goggles bridge + side dials (clear of brim!)
    { op: 'add_cuboid', name: 'CapTopPleat', parent: 'Head', from: [-3.6, 33.7, -3.8], to: [3.6, 34.4, 3.8], materialTag: 'cap_fabric' },
    { op: 'add_cuboid', name: 'CapBrimTrim', parent: 'Head', from: [-4.7, 30.85, 4.9], to: [4.7, 31.35, 5.65], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'CapBadge', parent: 'Head', from: [-0.95, 31.7, 4.1], to: [0.95, 33.1, 4.65], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'GoggleBridge', parent: 'Head', from: [-0.6, 29.0, 4.25], to: [0.6, 29.9, 4.95], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'GoggleRimRightTop', parent: 'Head', from: [-3.5, 30.45, 4.15], to: [-0.3, 30.9, 5.28], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'GoggleRimRightTop', newName: 'GoggleRimLeftTop', targetParent: 'Head' },
    { op: 'add_cuboid', name: 'GoggleRimRightBot', parent: 'Head', from: [-3.5, 27.95, 4.15], to: [-0.3, 28.4, 5.28], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'GoggleRimRightBot', newName: 'GoggleRimLeftBot', targetParent: 'Head' },
    { op: 'add_cuboid', name: 'GoggleDialRight', parent: 'Head', from: [-4.65, 28.9, 2.2], to: [-4.0, 30.1, 3.6], materialTag: 'copper_metal' },
    { op: 'duplicate_mirror', sourceName: 'GoggleDialRight', newName: 'GoggleDialLeft', targetParent: 'Head' },
    { op: 'add_cuboid', name: 'EarValveRight', parent: 'Head', from: [-4.8, 25.8, -0.8], to: [-4.1, 27.6, 1.0], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'EarValveRight', newName: 'EarValveLeft', targetParent: 'Head' },

    // --- Vest Lapels, Brass Buttons, Bandolier & Pocket Watch ---
    { op: 'add_cuboid', name: 'VestLapelRight', parent: 'Body', from: [-3.7, 17.5, 2.1], to: [-1.1, 23.4, 2.75], origin: [-2.4, 20.5, 2.4], rotation: [0, 0, -8], materialTag: 'vest_outer' },
    { op: 'duplicate_mirror', sourceName: 'VestLapelRight', newName: 'VestLapelLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'NeckScarf', parent: 'Body', from: [-2.0, 21.6, 2.05], to: [2.0, 23.6, 2.9], materialTag: 'copper_metal' },
    { op: 'add_cuboid', name: 'ChestBandolier', parent: 'Body', from: [-3.6, 14.5, 2.2], to: [-2.3, 23.2, 2.85], origin: [0, 18.8, 2.5], rotation: [0, 0, 24], materialTag: 'leather_dark' },
    { op: 'add_cuboid', name: 'BandolierVialA', parent: 'Body', from: [-2.0, 19.3, 2.65], to: [-0.95, 21.1, 3.35], materialTag: 'glass_cyan' },
    { op: 'add_cuboid', name: 'BandolierVialB', parent: 'Body', from: [-0.55, 18.4, 2.65], to: [0.5, 20.2, 3.35], materialTag: 'glass_emerald' },
    { op: 'add_cuboid', name: 'PocketWatch', parent: 'Body', from: [1.5, 15.2, 2.55], to: [3.2, 16.9, 3.2], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'PocketWatchChain', parent: 'Body', from: [0.1, 15.2, 2.6], to: [1.6, 15.75, 2.95], materialTag: 'brass_metal' },

    // --- Leather Craftsman Apron ---
    { op: 'add_cuboid', name: 'ApronBib', parent: 'Body', from: [-3.4, 13.5, 2.15], to: [3.4, 18.6, 2.85], materialTag: 'leather_apron' },
    { op: 'add_cuboid', name: 'ApronStrapRight', parent: 'Body', from: [-3.1, 18.4, 2.15], to: [-1.8, 23.6, 2.75], materialTag: 'leather_apron' },
    { op: 'duplicate_mirror', sourceName: 'ApronStrapRight', newName: 'ApronStrapLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'ApronSkirtFront', parent: 'Body', from: [-4.15, 7.6, 2.05], to: [4.15, 13.5, 2.85], materialTag: 'leather_apron' },
    { op: 'add_cuboid', name: 'ApronSkirtRight', parent: 'Body', from: [-4.4, 8.6, -1.8], to: [-3.65, 13.5, 2.45], materialTag: 'leather_apron' },
    { op: 'duplicate_mirror', sourceName: 'ApronSkirtRight', newName: 'ApronSkirtLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'ApronPocket', parent: 'Body', from: [-2.6, 9.6, 2.7], to: [2.6, 12.2, 3.25], materialTag: 'leather_dark' },
    { op: 'add_cuboid', name: 'ApronRivetRight', parent: 'Body', from: [-3.1, 12.6, 2.75], to: [-2.4, 13.3, 3.1], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'ApronRivetRight', newName: 'ApronRivetLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'BeltPouchRight', parent: 'Body', from: [-4.8, 11.4, -1.0], to: [-3.8, 14.3, 1.5], materialTag: 'leather_trim' },
    { op: 'duplicate_mirror', sourceName: 'BeltPouchRight', newName: 'BeltPouchLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'BeltPouchClaspRight', parent: 'Body', from: [-4.95, 12.4, -0.2], to: [-4.5, 13.2, 0.7], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'BeltPouchClaspRight', newName: 'BeltPouchClaspLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'BeltWrenchHandle', parent: 'Body', from: [4.2, 9.4, -0.8], to: [4.9, 13.8, 0.0], origin: [4.5, 13.0, -0.4], rotation: [12, 0, 10], materialTag: 'steel_metal' },
    { op: 'add_cuboid', name: 'BeltWrenchHead', parent: 'Body', from: [4.0, 8.2, -1.2], to: [5.1, 9.6, 0.4], origin: [4.5, 13.0, -0.4], rotation: [12, 0, 10], materialTag: 'steel_metal' },

    // --- Steam Backpack Boiler, Pressure Gauge, Chimney & Valves ---
    { op: 'add_cuboid', name: 'PackHarnessRight', parent: 'Body', from: [-3.0, 14.2, -2.55], to: [-1.8, 23.6, -1.95], materialTag: 'leather_dark' },
    { op: 'duplicate_mirror', sourceName: 'PackHarnessRight', newName: 'PackHarnessLeft', targetParent: 'Body' },
    { op: 'add_cuboid', name: 'BoilerBandTop', parent: 'Body', from: [-2.05, 20.4, -6.65], to: [2.05, 21.4, -4.75], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'BoilerBandMid', parent: 'Body', from: [-2.05, 17.9, -6.65], to: [2.05, 18.8, -4.75], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'BoilerBandBot', parent: 'Body', from: [-2.05, 15.6, -6.65], to: [2.05, 16.5, -4.75], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'BoilerFlangeLeft', parent: 'Body', from: [1.8, 16.8, -6.3], to: [3.2, 20.2, -4.9], materialTag: 'copper_metal' },
    { op: 'add_cuboid', name: 'BoilerGaugeFrame', parent: 'Body', from: [2.2, 17.6, -6.45], to: [3.5, 19.6, -4.95], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'BoilerGaugeFace', parent: 'Body', from: [3.35, 18.0, -6.05], to: [3.65, 19.2, -5.35], materialTag: 'glass_cyan' },
    { op: 'add_cuboid', name: 'ExhaustPipeBase', parent: 'Body', from: [-2.8, 21.8, -5.4], to: [-1.4, 24.4, -4.0], materialTag: 'iron_dark' },
    { op: 'add_cuboid', name: 'ExhaustPipeStack', parent: 'Body', from: [-2.6, 24.4, -5.2], to: [-1.6, 28.4, -4.2], materialTag: 'iron_dark' },
    { op: 'add_cuboid', name: 'ExhaustPipeRim', parent: 'Body', from: [-2.9, 28.1, -5.5], to: [-1.3, 29.0, -3.9], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'SideTankRight', parent: 'Body', from: [-3.8, 15.0, -5.8], to: [-2.1, 20.6, -4.1], materialTag: 'copper_metal' },
    { op: 'add_cuboid', name: 'SideTankCapRight', parent: 'Body', from: [-3.6, 20.6, -5.6], to: [-2.3, 21.4, -4.3], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'ValveWheel', parent: 'Body', from: [-3.9, 17.2, -6.6], to: [-2.3, 18.8, -5.9], materialTag: 'brass_metal' },

    // --- Arm Pauldron Plates, Bracers & Leather Gloves ---
    { op: 'add_cuboid', name: 'PauldronRimRight', parent: 'RightArm', from: [-8.75, 20.1, -2.75], to: [-3.65, 21.2, 2.75], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'PauldronRimRight', newName: 'PauldronRimLeft', targetParent: 'LeftArm' },
    { op: 'add_cuboid', name: 'PauldronCrestRight', parent: 'RightArm', from: [-7.5, 24.3, -1.6], to: [-4.9, 25.1, 1.6], materialTag: 'copper_metal' },
    { op: 'duplicate_mirror', sourceName: 'PauldronCrestRight', newName: 'PauldronCrestLeft', targetParent: 'LeftArm' },
    { op: 'add_cuboid', name: 'BracerPlateRight', parent: 'RightArm', from: [-8.45, 14.0, -2.45], to: [-3.65, 16.8, 2.45], materialTag: 'copper_metal' },
    { op: 'duplicate_mirror', sourceName: 'BracerPlateRight', newName: 'BracerPlateLeft', targetParent: 'LeftArm' },
    { op: 'add_cuboid', name: 'GloveRight', parent: 'RightArm', from: [-8.2, 11.9, -2.2], to: [-3.8, 13.8, 2.2], materialTag: 'leather_dark' },
    { op: 'duplicate_mirror', sourceName: 'GloveRight', newName: 'GloveLeft', targetParent: 'LeftArm' },
    { op: 'add_cuboid', name: 'ArmRivetRight', parent: 'RightArm', from: [-8.75, 22.0, -0.6], to: [-8.2, 23.2, 0.6], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'ArmRivetRight', newName: 'ArmRivetLeft', targetParent: 'LeftArm' },

    // --- Leg Knee Pads, Boot Cuffs, Straps & Soles ---
    { op: 'add_cuboid', name: 'KneePadRight', parent: 'RightLeg', from: [-3.7, 5.9, 1.9], to: [-0.3, 8.5, 2.75], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'KneePadRight', newName: 'KneePadLeft', targetParent: 'LeftLeg' },
    { op: 'add_cuboid', name: 'BootCuffRight', parent: 'RightLeg', from: [-4.45, 4.7, -2.45], to: [0.45, 6.0, 2.45], materialTag: 'leather_trim' },
    { op: 'duplicate_mirror', sourceName: 'BootCuffRight', newName: 'BootCuffLeft', targetParent: 'LeftLeg' },
    { op: 'add_cuboid', name: 'BootSoleRight', parent: 'RightLeg', from: [-4.4, -0.05, -2.35], to: [0.4, 0.9, 3.15], materialTag: 'iron_dark' },
    { op: 'duplicate_mirror', sourceName: 'BootSoleRight', newName: 'BootSoleLeft', targetParent: 'LeftLeg' },
    { op: 'add_cuboid', name: 'BootBuckleRight', parent: 'RightLeg', from: [-2.8, 2.8, 2.15], to: [-1.2, 4.2, 2.7], materialTag: 'brass_metal' },
    { op: 'duplicate_mirror', sourceName: 'BootBuckleRight', newName: 'BootBuckleLeft', targetParent: 'LeftLeg' },

    // --- Prop 1: Blacksmith Hammer mounted in RightItemPivot (angled forward & outward clear of chest!) ---
    { op: 'add_group', name: 'BlacksmithHammer', parent: 'RightItemPivot', origin: [-7.0, 13.5, 2.0], rotation: [56, 0, 12], socket: 'right_hand_tool' },
    { op: 'add_cuboid', name: 'HammerPommel', parent: 'BlacksmithHammer', from: [-7.85, 11.4, 1.15], to: [-6.15, 12.6, 2.85], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'HammerGripWrap', parent: 'BlacksmithHammer', from: [-7.65, 12.6, 1.35], to: [-6.35, 16.5, 2.65], materialTag: 'leather_dark' },
    { op: 'add_cuboid', name: 'HammerShaft', parent: 'BlacksmithHammer', from: [-7.55, 16.5, 1.45], to: [-6.45, 24.4, 2.55], materialTag: 'wood_handle' },
    { op: 'add_cuboid', name: 'HammerFerrule', parent: 'BlacksmithHammer', from: [-7.9, 23.0, 1.1], to: [-6.1, 24.6, 2.9], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'HammerHeadCore', parent: 'BlacksmithHammer', from: [-8.85, 24.4, -1.8], to: [-5.15, 28.0, 5.2], materialTag: 'steel_metal' },
    { op: 'add_cuboid', name: 'HammerHeadFaceFront', parent: 'BlacksmithHammer', from: [-9.1, 24.15, 4.9], to: [-4.9, 28.25, 6.2], materialTag: 'iron_dark' },
    { op: 'add_cuboid', name: 'HammerHeadPeenBack', parent: 'BlacksmithHammer', from: [-8.25, 25.0, -3.5], to: [-5.75, 27.4, -1.7], materialTag: 'iron_dark' },
    { op: 'add_cuboid', name: 'HammerBandFront', parent: 'BlacksmithHammer', from: [-9.0, 24.3, 3.0], to: [-5.0, 28.1, 3.9], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'HammerBandBack', parent: 'BlacksmithHammer', from: [-9.0, 24.3, -0.4], to: [-5.0, 28.1, 0.5], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'HammerCapTop', parent: 'BlacksmithHammer', from: [-8.0, 27.95, 1.0], to: [-6.0, 28.8, 3.0], materialTag: 'brass_metal' },

    // --- Prop 2: Glowing Amber Potion Bottle mounted in LeftItemPivot ---
    { op: 'add_group', name: 'AmberBottle', parent: 'LeftItemPivot', origin: [6.4, 13.5, 2.3], rotation: [12, 0, 8], socket: 'left_hand_item' },
    { op: 'add_cuboid', name: 'BottleBase', parent: 'AmberBottle', from: [5.0, 11.4, 0.9], to: [7.8, 14.4, 3.7], materialTag: 'glass_amber' },
    { op: 'add_cuboid', name: 'BottleCollarGlass', parent: 'AmberBottle', from: [5.35, 14.4, 1.25], to: [7.45, 15.2, 3.35], materialTag: 'glass_amber' },
    { op: 'add_cuboid', name: 'BottleBeltRing', parent: 'AmberBottle', from: [4.85, 12.6, 0.75], to: [7.95, 13.3, 3.85], materialTag: 'leather_dark' },
    { op: 'add_cuboid', name: 'BottleNeck', parent: 'AmberBottle', from: [5.7, 15.2, 1.6], to: [7.1, 16.5, 3.0], materialTag: 'glass_amber' },
    { op: 'add_cuboid', name: 'BottleRim', parent: 'AmberBottle', from: [5.45, 16.4, 1.35], to: [7.35, 16.95, 3.25], materialTag: 'brass_metal' },
    { op: 'add_cuboid', name: 'BottleCork', parent: 'AmberBottle', from: [5.75, 16.9, 1.65], to: [7.05, 18.0, 2.95], materialTag: 'cork_stop' },
    { op: 'add_cuboid', name: 'BottleLiquidCore', parent: 'AmberBottle', from: [5.3, 11.7, 1.2], to: [7.5, 13.8, 3.4], materialTag: 'glass_amber' },
  ];

  handleEditGeometry(store, { projectName, operations: ops });

  // 3. Re-run crisp procedural pixel-art painting over all faces for cohesive shading.
  await handlePaintTexture(store, {
    projectName,
    mode: 'procedural_palette',
    stylePreset: 'steampunk',
  });

  // 4. Render orthographic + isometric preview PNGs to verify silhouette & textures.
  const preview = handleRenderPreview(store, {
    projectName,
    views: ['front', 'back', 'left', 'right', 'iso'],
    showWireframe: false,
  });

  // 5. Validate against both Figura and Animation Studio targets.
  const validation = handleValidateAsset(store, {
    projectName,
    target: 'both',
  });

  // 6. Export .bbmodel, .glb, png_atlas, and figura_bundle.
  const exported = options.exportFiles !== false
    ? handleExportAsset(store, {
        projectName,
        formats: ['bbmodel', 'glb', 'png_atlas', 'figura_bundle'],
        outputDir: options.outputDir,
      })
    : { projectName, revision: validation.stats.groupCount, outputDir: '', files: [] };

  return {
    projectName,
    stats: validation.stats,
    validation,
    exported,
    previewViews: preview.rendered.map((r) => ({ view: r.view, bytes: r.bytes })),
  };
}
