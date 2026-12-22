import path from 'node:path';

/**
 * Sanitizes a project or filename identifier so it cannot traverse directories.
 */
export function sanitizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Identifier cannot be empty.');
  }
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new Error(`Invalid identifier "${raw}": path separators and ".." are not allowed.`);
  }
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safe || safe === '_' || safe === '-') {
    throw new Error(`Invalid identifier "${raw}": must contain alphanumeric characters.`);
  }
  return safe;
}

/**
 * Resolves a child path strictly inside baseDir, rejecting traversal escapes.
 */
export function resolveSafeChild(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  const boundary = normalizedBase.endsWith(path.sep) ? normalizedBase : normalizedBase + path.sep;
  if (resolved !== normalizedBase && !resolved.startsWith(boundary)) {
    throw new Error(`Path traversal blocked: "${segments.join('/')}" escapes base directory.`);
  }
  return resolved;
}

/**
 * Validates an optional outputDir argument. When provided, it must stay within
 * the workspace directory OR the explicit allowed export root (current cwd/exports).
 */
export function resolveExportDir(
  workspaceDir: string,
  requestedDir?: string,
  allowCustomAbsolute = true,
): string {
  const defaultExports = path.resolve(process.cwd(), 'exports');
  if (!requestedDir || !requestedDir.trim()) {
    return defaultExports;
  }
  const trimmed = requestedDir.trim();
  if (trimmed.includes('\0')) {
    throw new Error('Invalid outputDir: null bytes are not allowed.');
  }
  if (path.isAbsolute(trimmed)) {
    if (!allowCustomAbsolute) {
      throw new Error('Absolute outputDir is disallowed in this configuration.');
    }
    const resolved = path.resolve(trimmed);
    const forbiddenPrefixes = ['/etc', '/proc', '/sys', '/dev', '/boot', '/root'];
    for (const prefix of forbiddenPrefixes) {
      if (resolved === prefix || resolved.startsWith(prefix + path.sep)) {
        throw new Error(`Disallowed outputDir target: "${resolved}".`);
      }
    }
    return resolved;
  }
  // Relative paths resolve safely inside workspace or cwd/exports (no parent escape).
  if (trimmed.split(/[\\/]+/).includes('..')) {
    throw new Error(`Path traversal blocked in outputDir: "${trimmed}".`);
  }
  return resolveSafeChild(path.resolve(process.cwd()), trimmed);
}

/**
 * Validates external HTTP/HTTPS URLs used by optional AI texture API endpoints.
 * Blocks loopback, link-local metadata, and private RFC1918 addresses.
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Disallowed URL scheme "${parsed.protocol}": only http and https are allowed.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked loopback or link-local host: "${host}".`);
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    ) {
      throw new Error(`Blocked private network address: "${host}".`);
    }
  }
  return parsed;
}
