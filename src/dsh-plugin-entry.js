// Package entry: the module a DSH host imports for `dsh-cindy-host`.
//
// `src/dsh-plugin.js` is imported here, inside a handler, instead of being the
// entry itself. Static imports are evaluated before any surrounding code runs,
// so an error thrown while this plugin's modules load could not be caught, and
// DSH Desktop reports nothing for it (issue #5). The wrapper records the
// failure and rethrows the original error, so the host still refuses to mount
// a broken plugin exactly as before.
//
// The export list mirrors `src/dsh-plugin.js`; `test/plugin-entry.test.js`
// holds the two in step.
import { reportPluginLoadFailure } from './plugin-load-diagnostic.js';
import { HOST_PLUGIN_VERSION } from './host-version.js';

let plugin;
try {
  plugin = await import('./dsh-plugin.js');
} catch (error) {
  throw await reportPluginLoadFailure(error, { version: HOST_PLUGIN_VERSION, entry: import.meta.url });
}

export const name = plugin.name;
export const inject = plugin.inject;
export const Config = plugin.Config;
export const BOUNDARY_SILENCE_MS = plugin.BOUNDARY_SILENCE_MS;
export const buildDshSource = plugin.buildDshSource;
export const boundaryVerdict = plugin.boundaryVerdict;
export const buildDiagnostics = plugin.buildDiagnostics;
export const capabilityProvider = plugin.capabilityProvider;
export const buildGoalWrite = plugin.buildGoalWrite;
export const readSessionMeta = plugin.readSessionMeta;
export const foldTitleSnapshots = plugin.foldTitleSnapshots;
export const sessionFlagsWriter = plugin.sessionFlagsWriter;
export const createSettingsScope = plugin.createSettingsScope;
export const arbitrateInteraction = plugin.arbitrateInteraction;
export const apply = plugin.apply;
