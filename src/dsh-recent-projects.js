import { isAbsolute } from 'node:path';

// DSH 0.4 workspaces name an environment; the first directory is the one
// represented by a Cindy project key. Older registries store the path directly.
export function workspaceMainDirectory(registry, workspace) {
  if (workspace?.defaultEnvironmentId !== undefined) {
    return registry.environments?.mainDirectory?.(workspace.defaultEnvironmentId);
  }
  return workspace?.path;
}

/** Cindy's picker uses a recent-workdir wire row, but native DSH owns project membership.
 * updatedAt is the registry's best available ordering timestamp, not a session-use log.
 * Do not probe paths to fill the optional exists flag or inspect workspace session IDs. */
export function readDshRecentProjects(registry) {
  if (typeof registry?.list !== 'function') throw new Error('Native Workspace registry is unavailable');
  const workspaces = registry.list();
  if (!Array.isArray(workspaces)) throw new Error('Invalid native Workspace list');
  const rows = workspaces.map(workspace => {
    const path = workspaceMainDirectory(registry, workspace);
    const updatedAt = workspace?.updatedAt;
    const timestamp = typeof updatedAt === 'string' ? Date.parse(updatedAt) : NaN;
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || !Number.isFinite(timestamp)) {
      throw new Error('Invalid native Workspace metadata');
    }
    return { path, lastUsedAt: new Date(timestamp).toISOString() };
  });
  // Sort only the wire projection; the DSH registry's manual order is not rewritten.
  return rows.sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt));
}
