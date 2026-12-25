#!/usr/bin/env node
/**
 * Reproduces a `link:`-installed plugin inside the real DSH Desktop runtime
 * (issue #5) and checks that this checkout loads there.
 *
 * The release gate (`tools/verify-dsh-release.mjs`) installs the plugin into a
 * profile, where `@deepseek-ai/dsh-session-store` resolves by name. A plugin
 * mounted from outside the profile gets the host's session package but not the
 * store. That host is modelled here with a resolve hook: plugin modules are
 * handed the Desktop session package and no other DSH package, while the
 * Desktop's own modules resolve their peers as usual.
 *
 * Must run under the Desktop's Electron, against its installed app.asar, so
 * that reading and importing inside the archive are the real ones:
 *
 *   ELECTRON_RUN_AS_NODE=1 "DeepSeek Harness.exe" tools/desktop-link-layout-probe.mjs \
 *     --asar "<install dir>/resources/app.asar" --previous-surface <0.1.56 src/dsh-session-surface.js> \
 *     --home <writable directory>
 *
 * `--previous-surface` is the surface module of a release that requests the
 * store by name only (`git show v0.1.56:src/dsh-session-surface.js`); the
 * probe first proves that it fails here. `--home` receives a plugin copy that
 * is made to fail, and the load-error log; nothing in the real DSH home is
 * read or written. Exit status 0 means every check passed.
 */
import { registerHooks } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const option = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const asar = option('--asar');
const previousSurface = option('--previous-surface');
const home = option('--home');
if (!asar || !previousSurface || !home) {
  console.error('usage: --asar <resources/app.asar> --previous-surface <file> --home <writable dir>');
  process.exit(2);
}
if (!process.versions.electron) {
  console.error('run this probe with the Desktop executable and ELECTRON_RUN_AS_NODE=1: a plain Node cannot read app.asar');
  process.exit(2);
}

const SESSION = '@deepseek-ai/dsh-session';
const asarUrl = pathToFileURL(asar).href;
const at = (name, file) => pathToFileURL(`${asar}/dsh/node_modules/@deepseek-ai/${name}/${file}`).href;
const sessionUrl = at('dsh-session', 'lib/index.js');
const injected = new Map([[SESSION, sessionUrl], [`${SESSION}/package.json`, at('dsh-session', 'package.json')]]);
let injectedCount = 0;
let refused = 0;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (injected.has(specifier)) {
      injectedCount++;
      return { url: injected.get(specifier), shortCircuit: true };
    }
    if (context.parentURL?.startsWith(asarUrl)) return nextResolve(specifier, context);
    // Not on a linked plugin's resolution chain: the root by name is not
    // found, and subpaths the package does not export.
    if (specifier.startsWith('@deepseek-ai/dsh-')) {
      refused++;
      const subpath = specifier.startsWith(`${SESSION}/`) ? `'${specifier.slice(SESSION.length)}'` : null;
      throw Object.assign(
        new Error(subpath
          ? `Package subpath ${subpath} is not defined by "exports"`
          : `Cannot find package '${specifier}' imported from ${context.parentURL}`),
        { code: subpath ? 'ERR_PACKAGE_PATH_NOT_EXPORTED' : 'ERR_MODULE_NOT_FOUND' },
      );
    }
    return nextResolve(specifier, context);
  },
});

const checks = [];
function check(label, ok, detail = '') {
  checks.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
}

// 1. The release that asks for the store by name only fails in this host.
try {
  await import(pathToFileURL(resolve(previousSurface)).href);
  check('the previous surface module fails in a link-style host', false, 'it loaded');
} catch (error) {
  check('the previous surface module fails in a link-style host', error.code === 'ERR_MODULE_NOT_FOUND', `${error.code}: ${error.message.split('\n')[0]}`);
}

// 2. This checkout's surface module.
const surface = await import(pathToFileURL(join(repoRoot, 'src/dsh-session-surface.js')).href);
const hostStore = await import(at('dsh-session-store', 'lib/index.js'));
const session = await import(sessionUrl);
check('foldSurface is the Desktop store function', surface.foldSurface === hostStore.foldSurface, surface.FOLD_SURFACE_SOURCE);
check('event helpers are the Desktop session functions', surface.deriveEventMessage === session.deriveEventMessage && surface.isAppendSurfaceEvent === session.isAppendSurfaceEvent);
check('the store was not handed to the plugin by name', surface.FOLD_SURFACE_SOURCE === at('dsh-session-store', 'lib/index.js'));

// 3. The package entry, the module a host imports.
const before = refused;
const entry = await import(pathToFileURL(join(repoRoot, 'src/dsh-plugin-entry.js')).href);
check('plugin entry loads under Electron with the Desktop session packages', entry.name === 'dsh-cindy-host' && typeof entry.apply === 'function', `name=${entry.name}`);
console.log(`info: ${injectedCount} session injections; ${refused - before} other DSH specifiers refused while loading the entry`);

// 4. The entry records a module-evaluation failure and rethrows the original error.
const { HOST_PLUGIN_VERSION } = await import(pathToFileURL(join(repoRoot, 'src/host-version.js')).href);
const broken = join(home, 'broken-plugin');
mkdirSync(broken, { recursive: true });
for (const file of ['dsh-plugin-entry.js', 'plugin-load-diagnostic.js', 'host-version.js']) copyFileSync(join(repoRoot, 'src', file), join(broken, file));
writeFileSync(join(broken, 'dsh-plugin.js'), "throw new TypeError('probe: session surface is missing foldSurface');\n");
process.env.DSH_HOME = home;
const error = await import(pathToFileURL(join(broken, 'dsh-plugin-entry.js')).href).then(() => null, reason => reason);
const logFile = join(home, 'logs', 'dsh-cindy-host', 'dsh-cindy-host-load-error.log');
const log = readFileSync(logFile, 'utf8');
check('a failing entry rethrows the original error', error?.name === 'TypeError' && /probe: session surface/.test(error.message));
check('the failure is in <DSH_HOME>/logs before the throw', log.includes(`dsh-cindy-host ${HOST_PLUGIN_VERSION} failed to load`) && log.includes(`electron ${process.versions.electron}`), logFile);

const manifest = JSON.parse(readFileSync(new URL('../package.json', sessionUrl), 'utf8'));
console.log(`runtime: electron ${process.versions.electron}, node ${process.version}, dsh-session ${manifest.version}`);
console.log(checks.every(Boolean) ? 'DESKTOP_LINK_LAYOUT_PROBE_PASSED' : 'DESKTOP_LINK_LAYOUT_PROBE_FAILED');
process.exit(checks.every(Boolean) ? 0 : 1);
