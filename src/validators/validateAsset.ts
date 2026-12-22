import {
  FACE_NAMES,
  RESERVED_HUMANOID_BONES,
  type ProjectData,
  type ProjectStats,
  type ValidationIssue,
  type ValidationReport,
} from '../types/project.ts';
import { getCuboidWorldBoundingBox } from '../geometry/math.ts';
import { findUVOverlaps } from '../geometry/uvPacker.ts';
import { exportToBbmodel } from '../exporters/bbmodel.ts';

const REQUIRED_FIGURA_BONES = [
  'Head',
  'Body',
  'RightArm',
  'LeftArm',
  'RightLeg',
  'LeftLeg',
] as const;

export const FIGURA_MAX_GZIP_BYTES = 100 * 1024; // 100 KB
export const TRIANGLE_BUDGET_WARN = 2500;
export const TRIANGLE_BUDGET_TARGET_MIN = 1200;

export function computeProjectStats(project: ProjectData): ProjectStats {
  const bb = exportToBbmodel(project);
  const bbox = getCuboidWorldBoundingBox(project.elements);
  const cuboidCount = project.elements.length;

  return {
    groupCount: project.groups.length,
    cuboidCount,
    triangleCount: cuboidCount * 12,
    vertexCount: cuboidCount * 24,
    textureWidth: project.resolution.width,
    textureHeight: project.resolution.height,
    estimatedBbmodelBytes: bb.rawBytes,
    estimatedBbmodelGzipBytes: bb.gzipBytes,
    boundingBox: bbox,
  };
}

/**
 * Validates a project against Figura compatibility and/or animation studio rigging standards.
 */
export function validateAsset(
  project: ProjectData,
  target: 'figura' | 'animation_studio' | 'both' = 'both',
): ValidationReport {
  const issues: ValidationIssue[] = [];
  const stats = computeProjectStats(project);

  const checkFigura = target === 'figura' || target === 'both';
  const checkStudio = target === 'animation_studio' || target === 'both';

  // 1. Root existence check.
  const rootGroups = project.groups.filter((g) => g.parentId === null);
  if (rootGroups.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MISSING_ROOT',
      message: 'Project has no root bone group.',
      suggestion: 'Add a root group with parentId null to anchor the skeletal hierarchy.',
    });
  } else if (rootGroups.length > 1) {
    issues.push({
      severity: 'warning',
      code: 'MULTIPLE_ROOTS',
      message: `Found ${rootGroups.length} root groups (${rootGroups.map((g) => g.name).join(', ')}).`,
      suggestion: 'Parent secondary groups under a single "root" bone for clean animation studio imports.',
    });
  }

  // 2. Humanoid bone naming & pivot checks.
  const groupByName = new Map(project.groups.map((g) => [g.name, g]));
  if (project.meta.kind === 'character') {
    for (const req of REQUIRED_FIGURA_BONES) {
      if (!groupByName.has(req)) {
        const lowerMatch = project.groups.find((g) => g.name.toLowerCase() === req.toLowerCase());
        const spacedMatch = project.groups.find(
          (g) => g.name.replace(/\s+/g, '').toLowerCase() === req.toLowerCase(),
        );
        issues.push({
          severity: 'error',
          code: 'MISSING_BONE',
          message: lowerMatch
            ? `Bone "${lowerMatch.name}" has incorrect casing; expected exact "${req}".`
            : spacedMatch
              ? `Bone "${spacedMatch.name}" contains spaces; expected exact "${req}".`
              : `Required humanoid bone "${req}" is missing.`,
          node: lowerMatch?.name ?? spacedMatch?.name ?? req,
          suggestion: `Rename or add the bone group with exact case-sensitive name "${req}".`,
        });
      }
    }

    // Check optional item pivots for animation studio prop holding.
    if (checkStudio) {
      for (const pivot of ['RightItemPivot', 'LeftItemPivot']) {
        if (!groupByName.has(pivot)) {
          issues.push({
            severity: 'warning',
            code: 'MISSING_ITEM_PIVOT',
            message: `Optional hand socket bone "${pivot}" is missing.`,
            node: pivot,
            suggestion: `Add "${pivot}" as a child of "${pivot === 'RightItemPivot' ? 'RightArm' : 'LeftArm'}" for attaching tools/weapons.`,
          });
        }
      }
    }

    // Check 2-block humanoid height (32 Blockbench units ±4 tolerance for hats/accessories).
    if (stats.boundingBox.size[1] < 24 || stats.boundingBox.size[1] > 42) {
      issues.push({
        severity: 'warning',
        code: 'HEIGHT_OUT_OF_RANGE',
        message: `Character height is ${stats.boundingBox.size[1]} units (expected ~32 units / 2 blocks).`,
        suggestion: 'Scale body proportions so feet sit at y=0 and head top is near y=32.',
      });
    }
  }

  // 3. Check for accidental spaces or invalid names in bone groups.
  for (const grp of project.groups) {
    if (/\s/.test(grp.name)) {
      issues.push({
        severity: 'error',
        code: 'BONE_NAME_SPACES',
        message: `Bone group "${grp.name}" contains whitespace.`,
        node: grp.name,
        suggestion: `Rename "${grp.name}" to "${grp.name.replace(/\s+/g, '')}".`,
      });
    }
    if (!Array.isArray(grp.origin) || grp.origin.length !== 3 || grp.origin.some((v) => !Number.isFinite(v))) {
      issues.push({
        severity: 'error',
        code: 'INVALID_PIVOT',
        message: `Bone group "${grp.name}" has a missing or non-finite pivot origin.`,
        node: grp.name,
        suggestion: `Use edit_geometry set_pivot on "${grp.name}" with finite [x, y, z] coordinates.`,
      });
    }
    if (
      project.meta.kind === 'character' &&
      RESERVED_HUMANOID_BONES.includes(grp.name as never) &&
      grp.name !== 'root'
    ) {
      if (grp.name === 'Head' && Math.abs(grp.origin[1] - 24) > 2) {
        issues.push({
          severity: 'warning',
          code: 'SUSPICIOUS_PIVOT',
          message: `Head pivot Y is ${grp.origin[1]} (standard neck pivot is 24).`,
          node: grp.name,
          suggestion: 'Set Head pivot to [0, 24, 0] so head turns cleanly at the neck.',
        });
      }
      if ((grp.name === 'RightLeg' || grp.name === 'LeftLeg') && Math.abs(grp.origin[1] - 12) > 2) {
        issues.push({
          severity: 'warning',
          code: 'SUSPICIOUS_PIVOT',
          message: `${grp.name} pivot Y is ${grp.origin[1]} (standard hip pivot is 12).`,
          node: grp.name,
          suggestion: `Set ${grp.name} pivot Y to 12 so legs swing at the hip.`,
        });
      }
    }
  }

  // 4. Degenerate cuboids & missing parent checks.
  const groupIds = new Set(project.groups.map((g) => g.uuid));
  for (const el of project.elements) {
    if (!groupIds.has(el.parentGroupId)) {
      issues.push({
        severity: 'error',
        code: 'ORPHAN_CUBOID',
        message: `Cuboid "${el.name}" references missing parent group "${el.parentGroupId}".`,
        node: el.name,
        suggestion: `Re-parent "${el.name}" under a valid bone group.`,
      });
    }
    const dx = Math.abs(el.to[0] - el.from[0]);
    const dy = Math.abs(el.to[1] - el.from[1]);
    const dz = Math.abs(el.to[2] - el.from[2]);
    if (dx === 0 && dy === 0 && dz === 0) {
      issues.push({
        severity: 'error',
        code: 'DEGENERATE_CUBOID',
        message: `Cuboid "${el.name}" has zero size on all axes.`,
        node: el.name,
        suggestion: `Delete or expand "${el.name}" using edit_geometry.`,
      });
    }

    // UV bounds check.
    for (const face of FACE_NAMES) {
      const f = el.faces[face];
      if (!f) {
        issues.push({
          severity: 'error',
          code: 'MISSING_FACE_UV',
          message: `Cuboid "${el.name}" is missing UV data for face "${face}".`,
          node: el.name,
          suggestion: 'Run update_cuboid with repackUv: true to rebuild UV islands.',
        });
        continue;
      }
      const [u1, v1, u2, v2] = f.uv;
      if (
        u1 < 0 || v1 < 0 || u2 < 0 || v2 < 0 ||
        u1 > project.resolution.width || u2 > project.resolution.width ||
        v1 > project.resolution.height || v2 > project.resolution.height
      ) {
        issues.push({
          severity: 'error',
          code: 'UV_OUT_OF_BOUNDS',
          message: `Cuboid "${el.name}" face "${face}" UV [${f.uv.join(', ')}] exceeds ${project.resolution.width}x${project.resolution.height} atlas.`,
          node: el.name,
          suggestion: 'Repack UV islands into the atlas or expand texture resolution.',
        });
      }
    }
  }

  // 5. UV overlap check.
  const overlaps = findUVOverlaps(project);
  if (overlaps.length > 0) {
    const sample = overlaps.slice(0, 5);
    for (const ov of sample) {
      issues.push({
        severity: 'error',
        code: 'UV_OVERLAP',
        message: `UV overlap between ${ov.aElement}.${ov.aFace} and ${ov.bElement}.${ov.bFace} at [${ov.rect.join(', ')}].`,
        node: ov.aElement,
        suggestion: 'Call edit_geometry update_cuboid with repackUv: true to auto-pack non-overlapping UV islands.',
      });
    }
    if (overlaps.length > sample.length) {
      issues.push({
        severity: 'error',
        code: 'UV_OVERLAP_SUMMARY',
        message: `${overlaps.length - sample.length} additional overlapping UV face pairs detected.`,
        suggestion: 'Repack all UVs to eliminate every overlap.',
      });
    }
  }

  // 6. Texture nearest-neighbor filter check.
  if (project.textures.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MISSING_TEXTURE',
      message: 'Project has no embedded PNG textures.',
      suggestion: 'Create or paint a texture using paint_texture.',
    });
  } else {
    for (const tex of project.textures) {
      if (tex.filter !== 'nearest') {
        issues.push({
          severity: 'warning',
          code: 'NON_NEAREST_FILTER',
          message: `Texture "${tex.name}" filter is "${tex.filter}" (expected "nearest").`,
          suggestion: 'Enforce nearest-neighbor filtering to avoid blurry pixel-art rendering.',
        });
      }
    }
  }

  // 7. Triangle budget check.
  if (stats.triangleCount > TRIANGLE_BUDGET_WARN) {
    issues.push({
      severity: 'warning',
      code: 'TRIANGLE_BUDGET_HIGH',
      message: `Triangle count ${stats.triangleCount} exceeds recommended ${TRIANGLE_BUDGET_WARN} ceiling.`,
      suggestion: 'Merge decorative micro-cuboids or move fine surface detail into pixel-art texture pixels.',
    });
  } else if (project.meta.kind === 'character' && stats.triangleCount < TRIANGLE_BUDGET_TARGET_MIN) {
    issues.push({
      severity: 'info',
      code: 'TRIANGLE_BUDGET_LOW',
      message: `Character uses ${stats.triangleCount} triangles (studio hero range: ${TRIANGLE_BUDGET_TARGET_MIN}-${TRIANGLE_BUDGET_WARN}; plenty of budget left for layers, accessories, and props).`,
      suggestion: 'Optionally add layered armor, hair tufts, belt pouches, goggles, backpack, or held props.',
    });
  }

  // 8. Compressed .bbmodel size budget (<100 KB error for Figura).
  if (checkFigura && stats.estimatedBbmodelGzipBytes > FIGURA_MAX_GZIP_BYTES) {
    issues.push({
      severity: 'error',
      code: 'FIGURA_SIZE_EXCEEDED',
      message: `Compressed .bbmodel size is ${(stats.estimatedBbmodelGzipBytes / 1024).toFixed(1)} KB (exceeds Figura's 100 KB limit).`,
      suggestion: 'Reduce atlas resolution, quantize texture colors, or prune unused cuboids.',
    });
  } else if (checkStudio && stats.estimatedBbmodelGzipBytes > FIGURA_MAX_GZIP_BYTES) {
    issues.push({
      severity: 'warning',
      code: 'SIZE_LARGE',
      message: `Compressed .bbmodel size is ${(stats.estimatedBbmodelGzipBytes / 1024).toFixed(1)} KB.`,
      suggestion: 'Consider quantizing texture palette to reduce bundle size.',
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    projectName: project.meta.projectName,
    target,
    valid: errorCount === 0,
    errorCount,
    warningCount,
    stats,
    issues,
  };
}
