import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveSessionSurface } from '../src/dsh-session-surface-resolver.js';

const SESSION = '@deepseek-ai/dsh-session';
const STORE = '@deepseek-ai/dsh-session-store';
const fail = (code, message) => Object.assign(new Error(message), { code });

// A port double: a table of what resolves and what each module exports.
function host({ surface = undefined, root = splitRoot(), store = undefined, manifest, modules = {} } = {}) {
  const loaded = [];
  const sessionUrl = 'file:///host/node_modules/@deepseek-ai/dsh-session/lib/index.js';
  const resolve = specifier => {
    if (specifier === `${SESSION}/surface`) {
      if (surface === undefined) throw fail('ERR_PACKAGE_PATH_NOT_EXPORTED', `Package subpath './surface' is not defined by "exports" in /plugin/node_modules/@deepseek-ai/dsh-session/package.json`);
      return 'file:///host/node_modules/@deepseek-ai/dsh-session/lib/surface.js';
    }
    if (specifier === SESSION) return sessionUrl;
    if (specifier === `${SESSION}/package.json`) {
      if (manifest === false) throw fail('ERR_PACKAGE_PATH_NOT_EXPORTED', `Package subpath './package.json' is not defined by "exports" in /plugin/node_modules/@deepseek-ai/dsh-session/package.json`);
      return 'file:///host/node_modules/@deepseek-ai/dsh-session/package.json';
    }
    throw fail('ERR_MODULE_NOT_FOUND', `Cannot find package '${specifier}'`);
  };
  const importModule = async specifier => {
    loaded.push(specifier);
    if (specifier === STORE) {
      if (store === undefined) throw fail('ERR_MODULE_NOT_FOUND', `Cannot find package '${STORE}' imported from file:///plugin/src/dsh-session-surface.js`);
      if (store instanceof Error) throw store;
      return store;
    }
    if (specifier === sessionUrl) return root;
    // A module value that is an Error stands for a module that throws while evaluating.
    // A module value that is an Error stands for a module that throws while evaluating.
    if (specifier.endsWith('/lib/surface.js')) {
      if (surface instanceof Error) throw surface;
      return surface;
    }
    // A module value that is an Error stands for a module that throws while evaluating.
    if (modules[specifier] instanceof Error) throw modules[specifier];
    return modules[specifier];
  };
  const readManifest = async url => {
    if (!(url in modules)) throw fail('ENOENT', `ENOENT: no such file, open '${url}'`);
    return modules[url];
  };
  return { resolve, importModule, readManifest, loaded, sessionUrl };
}

const legacySurface = () => ({ deriveEventMessage() {}, isAppendSurfaceEvent() {}, foldSurface() {} });
const splitRoot = () => ({ deriveEventMessage() {}, isAppendSurfaceEvent() {}, interruptedTurnClosers() {} });
const storeUrl = 'file:///host/node_modules/@deepseek-ai/dsh-session-store/lib/index.js';
const storeManifest = { name: STORE, main: './lib/index.js' };
const storeManifestUrl = 'file:///host/node_modules/@deepseek-ai/dsh-session-store/package.json';
const beside = (foldSurface, root = splitRoot()) => ({
  root,
  store: undefined,
  modules: { [storeUrl]: { foldSurface }, [storeManifestUrl]: storeManifest },
});

test('older DSH: one legacy surface subpath provides all three helpers', async () => {
  const surface = legacySurface();
  const ports = host({ surface });
  const resolved = await resolveSessionSurface(ports);
  assert.equal(resolved.foldSurface, surface.foldSurface);
  assert.equal(resolved.source, `${SESSION}/surface`);
  assert.deepEqual(ports.loaded, ['file:///host/node_modules/@deepseek-ai/dsh-session/lib/surface.js']);
});

test('a legacy module that evaluates and throws propagates; it is not treated as a missing subpath', async () => {
  const ports = host({ surface: new SyntaxError('unexpected token') });
  await assert.rejects(resolveSessionSurface(ports), { name: 'SyntaxError', message: 'unexpected token' });
});

test('DSH 0.2.3-alpha.4 and later: event helpers from the session root, foldSurface from the store package by name', async () => {
  const root = splitRoot();
  const store = { foldSurface() {}, Session: class {} };
  const ports = host({ root, store });
  const resolved = await resolveSessionSurface(ports);
  assert.equal(resolved.deriveEventMessage, root.deriveEventMessage);
  assert.equal(resolved.isAppendSurfaceEvent, root.isAppendSurfaceEvent);
  assert.equal(resolved.foldSurface, store.foldSurface);
  assert.equal(resolved.source, STORE);
});

test('issue #5: the store is not resolvable by name, so it is loaded from beside the resolved session package', async () => {
  const ports = host(beside(function foldSurface() {}));
  const resolved = await resolveSessionSurface(ports);
  assert.equal(resolved.foldSurface.name, 'foldSurface');
  // The root is still the host's session package; only the store moves.
  assert.equal(resolved.source, storeUrl);
  assert.deepEqual(ports.loaded, [ports.sessionUrl, STORE, storeUrl]);
});

test('the sibling lookup still works when the session package does not export its manifest', async () => {
  const ports = host({ ...beside(function foldSurface() {}), manifest: false });
  const resolved = await resolveSessionSurface(ports);
  assert.equal(resolved.source, storeUrl);
});

test('a sibling entry follows the store manifest main, not a fixed file name', async () => {
  const ports = host({ modules: {
    ['file:///host/node_modules/@deepseek-ai/dsh-session-store/package.json']: { name: STORE, main: './lib/store.js' },
    ['file:///host/node_modules/@deepseek-ai/dsh-session-store/lib/store.js']: { foldSurface() {} },
  } });
  assert.equal((await resolveSessionSurface(ports)).source, 'file:///host/node_modules/@deepseek-ai/dsh-session-store/lib/store.js');
});

test('a package of another name beside the session package is never imported', async () => {
  const foreign = 'file:///host/node_modules/@deepseek-ai/dsh-session-store/lib/index.js';
  const ports = host({ modules: {
    ['file:///host/node_modules/@deepseek-ai/dsh-session-store/package.json']: { name: 'someone-elses/session-store', main: './lib/index.js' },
    [foreign]: { foldSurface() {} },
  } });
  await assert.rejects(resolveSessionSurface(ports), TypeError);
  assert.ok(!ports.loaded.includes(foreign));
});

test('a located store that throws while evaluating is reported, not masked by the sibling lookup', async () => {
  const ports = host({ ...beside(function foldSurface() {}), store: fail('ERR_MODULE_NOT_FOUND', `Cannot find package '@deepseek-ai/dsh-session-data' imported from ${storeUrl}`) });
  await assert.rejects(resolveSessionSurface(ports), { message: /Cannot find package '@deepseek-ai\/dsh-session-data'/ });
  assert.ok(!ports.loaded.includes(storeUrl));
});

test('a broken package configuration is never mistaken for an unresolvable store', async () => {
  const ports = host({ store: fail('ERR_INVALID_PACKAGE_CONFIG', `Invalid package config "${STORE}"`) });
  await assert.rejects(resolveSessionSurface(ports), { code: 'ERR_INVALID_PACKAGE_CONFIG' });
});

test('a sibling store that throws while evaluating propagates its own error', async () => {
  const ports = host({ modules: {
    ['file:///host/node_modules/@deepseek-ai/dsh-session-store/package.json']: storeManifest,
    [storeUrl]: new RangeError('store exploded'),
  } });
  await assert.rejects(resolveSessionSurface(ports), { name: 'RangeError', message: 'store exploded' });
});

test('without any store the failure names the session package, every path tried and the requirement', async () => {
  const ports = host({ root: splitRoot() });
  const error = await resolveSessionSurface(ports).then(() => null, reason => reason);
  assert.ok(error instanceof TypeError);
  for (const expected of [
    'DSH session surface is missing foldSurface',
    `neither ${STORE} nor a ${STORE} package beside ${ports.sessionUrl}`,
    `${SESSION}/surface (ERR_PACKAGE_PATH_NOT_EXPORTED)`,
    `${STORE} (ERR_MODULE_NOT_FOUND)`,
    'does not provide the Session Store package',
  ]) assert.ok(error.message.includes(expected), expected);
});

test('a session root without the event helpers fails with the helper names', async () => {
  await assert.rejects(resolveSessionSurface(host({ root: { isAppendSurfaceEvent() {} } })), { message: 'DSH session surface is missing deriveEventMessage' });
});

test('a legacy surface subpath that lacks foldSurface falls through to the split packages', async () => {
  const events = { deriveEventMessage() {}, isAppendSurfaceEvent() {} };
  const store = { foldSurface() {} };
  const resolved = await resolveSessionSurface(host({ surface: events, root: events, store }));
  assert.equal(resolved.foldSurface, store.foldSurface);
  assert.equal(resolved.source, STORE);
});

// Real modules and a real resolution chain, laid out like a `link:`-installed
// plugin: the session package is reachable from the plugin's own directory, the
// store package only from the host's node_modules.
const linkType = process.platform === 'win32' ? 'junction' : 'dir';
function linkedLayout(t, modulesRoot) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cindy-host-link-'));
  const links = [];
  // Unlink the junctions first so cleanup can never follow one into the host.
  t.after(() => {
    for (const link of links) { try { unlinkSync(link); } catch { /* already gone */ } }
    rmSync(dir, { recursive: true, force: true });
  });
  const link = (target, path) => {
    symlinkSync(target, path, linkType);
    links.push(path);
  };
  const hostModules = join(dir, 'host', 'node_modules', '@deepseek-ai');
  if (modulesRoot) {
    mkdirSync(dirname(hostModules), { recursive: true });
    link(join(modulesRoot, '@deepseek-ai'), hostModules);
  } else {
    const write = (relative, content) => {
      const file = join(hostModules, relative);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    };
    write('dsh-session/package.json', { name: SESSION, type: 'module', main: 'lib/index.js', exports: { '.': './lib/index.js', './package.json': './package.json' } });
    write('dsh-session/lib/index.js', `export const deriveEventMessage = () => 'event';\nexport const isAppendSurfaceEvent = () => true;\n`);
    write('dsh-session-store/package.json', { name: STORE, type: 'module', main: 'lib/index.js', exports: { '.': './lib/index.js' } });
    write('dsh-session-store/lib/index.js', `export const foldSurface = events => ({ nodes: events.map(event => event.seq) });\n`);
  }
  const plugin = join(dir, 'plugin');
  mkdirSync(join(plugin, 'node_modules', '@deepseek-ai'), { recursive: true });
  // Only the session package is linked into the plugin's resolution chain.
  link(join(hostModules, 'dsh-session'), join(plugin, 'node_modules', '@deepseek-ai', 'dsh-session'));
  mkdirSync(join(plugin, 'src'));
  for (const file of ['dsh-session-surface.js', 'dsh-session-surface-resolver.js']) {
    cpSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), join(plugin, 'src', file));
  }
  return { dir, hostModules, plugin };
}

test('real modules: a link-installed plugin loads foldSurface from the host beside its session package', async t => {
  const { hostModules, plugin } = linkedLayout(t);
  const surface = await import(pathToFileURL(join(plugin, 'src', 'dsh-session-surface.js')).href);
  assert.equal(surface.deriveEventMessage(), 'event');
  assert.equal(surface.isAppendSurfaceEvent(), true);
  assert.equal(surface.FOLD_SURFACE_SOURCE, pathToFileURL(join(hostModules, 'dsh-session-store', 'lib', 'index.js')).href);
  const hostStore = await import(pathToFileURL(join(hostModules, 'dsh-session-store', 'lib', 'index.js')).href);
  assert.equal(surface.foldSurface, hostStore.foldSurface);
  assert.deepEqual(surface.foldSurface([{ seq: 1 }, { seq: 2 }]), { nodes: [1, 2] });
});

// Opt-in: point at a DSH `node_modules` directory with real packages, such as
// the one tools/verify-dsh-release.mjs installs for the newest carrier.
//   DSH_TEST_NATIVE_MODULES=<dir> node --test test/dsh-session-surface.test.js
test('real DSH packages: a link-installed plugin on a split-surface carrier uses the host\'s own store', { skip: !process.env.DSH_TEST_NATIVE_MODULES }, async t => {
  const modulesRoot = process.env.DSH_TEST_NATIVE_MODULES;
  const at = (name, file) => pathToFileURL(join(modulesRoot, '@deepseek-ai', name, file)).href;
  // Junctions cannot point into an Electron asar; use an unpacked node_modules.
  if (!existsSync(join(modulesRoot, '@deepseek-ai', 'dsh-session', 'package.json'))) return t.skip('node_modules is not a linkable directory (asar)');
  const pkg = JSON.parse(readFileSync(join(modulesRoot, '@deepseek-ai', 'dsh-session', 'package.json'), 'utf8'));
  assert.ok(pkg.exports?.['./surface'] === undefined, `this case needs a split-surface carrier, got ${pkg.version}`);
  const { plugin } = linkedLayout(t, modulesRoot);
  const surface = await import(pathToFileURL(join(plugin, 'src', 'dsh-session-surface.js')).href);
  const session = await import(at('dsh-session', 'lib/index.js'));
  const store = await import(at('dsh-session-store', 'lib/index.js'));
  assert.equal(surface.foldSurface, store.foldSurface, 'must be the host\'s store function');
  assert.equal(surface.deriveEventMessage, session.deriveEventMessage);
  assert.equal(surface.isAppendSurfaceEvent, session.isAppendSurfaceEvent);
  assert.equal(surface.FOLD_SURFACE_SOURCE, at('dsh-session-store', 'lib/index.js'));

  // Same flow as tools/dsh-compat-smoke.mjs, on the host's own packages.
  const { ArraySessionData } = await import(at('dsh-session-data', 'lib/index.js'));
  const { createUserMessage } = await import(at('dsh-llm', 'lib/index.js'));
  const sessionId = session.SessionId('issue-5');
  const live = store.Session.fromData(new ArraySessionData(session.checkSessionLog(sessionId, session.buildSessionHeader(sessionId), undefined, undefined, 'snapshot')), { mode: 'create' });
  const user = live.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'issue 5' }], source: { kind: 'user', rpcId: 'issue-5-input' } }), { surfaceOp: 'append' });
  assert.deepEqual(surface.foldSurface(live.snapshotEvents()).nodes, [user.seq]);
  t.diagnostic(`DSH ${pkg.version}: foldSurface loaded from ${surface.FOLD_SURFACE_SOURCE}`);
});
