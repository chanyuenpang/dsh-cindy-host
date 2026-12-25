import { readFile } from 'node:fs/promises';
import { resolveSessionSurface } from './dsh-session-surface-resolver.js';

// DSH 0.2.3-alpha.4 moved the pure event helpers to dsh-session's root and the
// full surface fold to dsh-session-store. Older hosts still provide all three
// from one public subpath. A host that lets this plugin resolve the session
// package but not the store package by name (issue #5) is served from the
// store package installed beside the resolved session package.
const surface = await resolveSessionSurface({
  resolve: specifier => import.meta.resolve(specifier),
  importModule: specifier => import(specifier),
  readManifest: async url => JSON.parse(await readFile(new URL(url), 'utf8')),
});

export const deriveEventMessage = surface.deriveEventMessage;
export const isAppendSurfaceEvent = surface.isAppendSurfaceEvent;
export const foldSurface = surface.foldSurface;
/** Where `foldSurface` was loaded from: a package specifier or a file URL. */
export const FOLD_SURFACE_SOURCE = surface.source;
