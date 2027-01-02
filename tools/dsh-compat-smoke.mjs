/** Offline core-contract smoke against an isolated, explicitly installed DSH SDK.
 * Not a Web/relay/handset end-to-end test; no profile is installed or modified.
 * node tools/dsh-compat-smoke.mjs --runtime <npm-project> --plugin <unpacked-package>
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

function argument(name) {
  const index = process.argv.indexOf(name);
  assert.ok(index >= 0 && process.argv[index + 1], `Required argument: ${name}`);
  return resolve(process.argv[index + 1]);
}
const runtimeDir = argument('--runtime');
const pluginDir = argument('--plugin');
const fixtureDir = await mkdtemp(join(runtimeDir, 'compat-smoke-'));
process.env.DSH_HOME = join(fixtureDir, 'home');
process.env.DSH_PROFILE_DIR = join(fixtureDir, 'profile');
process.env.DSH_PROFILE = 'compat-smoke';
const anchor = pathToFileURL(join(runtimeDir, 'package.json'));
const requireRuntime = createRequire(anchor);
const load = name => import(pathToFileURL(requireRuntime.resolve(`@deepseek-ai/${name}`)));
const version = JSON.parse(await readFile(requireRuntime.resolve('@deepseek-ai/dsh-session/package.json'), 'utf8')).version;
assert.ok(['0.2.2-alpha.2', '0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.5', '0.2.3-alpha.2', '0.2.3-alpha.3', '0.2.3-alpha.4', '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.1-alpha.1', '0.4.1-alpha.2'].includes(version), 'This fixture matrix targets the reviewed DSH carriers with a preset lease');
const manifest = JSON.parse(await readFile(join(pluginDir, 'package.json'), 'utf8'));
const requirePlugin = createRequire(pathToFileURL(join(pluginDir, 'package.json')));
for (const sdk of ['dsh', 'dsh-agent', 'dsh-settings', 'dsh-app-boot']) {
  assert.equal(requireRuntime(`@deepseek-ai/${sdk}/package.json`).version, version, `Mixed SDK: ${sdk} does not match dsh-session`);
}
for (const peer of ['dsh-agent', 'dsh-session', 'dsh-settings', 'schemastery']) {
  assert.equal(requirePlugin.resolve(`@deepseek-ai/${peer}/package.json`), requireRuntime.resolve(`@deepseek-ai/${peer}/package.json`), `Plugin must resolve the isolated ${version} ${peer}, not a development/production copy`);
}
const { evaluatePluginCompatibility } = await load('dsh-app-boot');
let count = 0;
function passed(name) { count++; console.log(`PASS ${name}`); }
for (const supported of ['0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5', '0.2.2-alpha.2', '0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.5', '0.2.3-alpha.2', '0.2.3-alpha.3', '0.2.3-alpha.4', '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.1-alpha.1', '0.4.1-alpha.2']) {
  assert.equal(evaluatePluginCompatibility(manifest, {}, supported), undefined);
}
for (const unsupported of ['0.2.2-alpha.1', '0.2.2-alpha.3', '0.2.2-rc.4', '0.2.2-rc.6', '0.2.2', '0.2.3-alpha.1', '0.2.3-alpha.5', '0.2.3', '0.3.0-alpha.2', '0.3.0-rc.6', '0.3.0', '0.4.0-alpha.2', '0.4.0-alpha.4', '0.4.0-rc.3', '0.4.1-alpha.3', '0.4.0', '0.4.1']) {
  assert.ok(evaluatePluginCompatibility(manifest, {}, unsupported));
}
passed('actual DSH compatibility evaluator admits reviewed carriers and rejects unreviewed ones');
const semver = requireRuntime('semver');
const schemaVersion = JSON.parse(await readFile(requireRuntime.resolve('@deepseek-ai/schemastery/package.json'), 'utf8')).version;
assert.ok(semver.satisfies(schemaVersion, manifest.peerDependencies['@deepseek-ai/schemastery']));
assert.ok(!semver.satisfies('3.18.6-alpha.2', manifest.peerDependencies['@deepseek-ai/schemastery']));
assert.ok(!semver.satisfies('3.20.0-alpha.5', manifest.peerDependencies['@deepseek-ai/schemastery']));
assert.ok(!semver.satisfies('3.20.2-alpha.5', manifest.peerDependencies['@deepseek-ai/schemastery']));
assert.ok(!semver.satisfies('3.21.1-alpha.2', manifest.peerDependencies['@deepseek-ai/schemastery']));
assert.ok(!semver.satisfies('3.21.1-alpha.4', manifest.peerDependencies['@deepseek-ai/schemastery']));
passed('the actual DSH Schemastery satisfies the plugin peer, without admitting future alphas');
const boundData = ['0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.1-alpha.1', '0.4.1-alpha.2'].includes(version);
const splitSurface = version === '0.2.3-alpha.4' || boundData;
for (const [module, exportName, methods] of [
  ['dsh-api-session-controller', 'SessionController', ['list', 'create', 'resolveAgent', 'selectModel', 'prompt', 'updateQueue', 'cancel',
    ...(splitSurface ? [] : ['modelCatalog'])]],
  ...(splitSurface ? [['dsh-api-settings-controller', 'ModelController', ['catalog']]] : []),
  ['dsh-settings', 'SettingsForms', ['describe', 'update', 'replace', 'mutate']],
  ['dsh-workspace', 'WorkspaceRegistry', ['archiveSession', 'unarchiveSession']],
]) {
  const exports = await load(module);
  for (const method of methods) assert.equal(typeof exports[exportName].prototype[method], 'function', `${exportName}.${method}`);
}
passed('DSH controller/settings/archive method contracts remain present (signature check, not behavioral acceptance)');

// Resolve the unpacked plugin through the isolated SDK's node_modules, never the
// Desktop installation or the checkout's older development peer graph.
const plugin = await import(pathToFileURL(join(pluginDir, 'src/dsh-plugin.js')));
const { foldSessionEvent, promptRpcIdOf } = await import(pathToFileURL(join(pluginDir, 'src/dsh-message-fold.js')));
const { durableInputEvidence } = await import(pathToFileURL(join(pluginDir, 'src/dsh-input-delivery.js')));
const sessionApi = await load('dsh-session');
const surface = await import(pathToFileURL(join(pluginDir, 'src/dsh-session-surface.js')));
const surfaceEvents = splitSurface ? sessionApi : await load('dsh-session/surface');
const store = splitSurface ? await load('dsh-session-store') : surfaceEvents;
assert.equal(surface.foldSurface, store.foldSurface);
assert.equal(surface.deriveEventMessage, surfaceEvents.deriveEventMessage);
assert.equal(surface.isAppendSurfaceEvent, surfaceEvents.isAppendSurfaceEvent);
// Under the host's node_modules both packages resolve by name: the plugin must
// use those instances, never a package found by a filesystem guess.
assert.equal(surface.FOLD_SURFACE_SOURCE, splitSurface ? '@deepseek-ai/dsh-session-store' : '@deepseek-ai/dsh-session/surface');
const { createUserMessage, createAssistantMessage } = await load('dsh-llm');
const { Context } = await load('cordis');
const { default: Loader } = await load('cordis-plugin-loader');
const root = new Context();
try {
  // Exercise the real Cordis projection, not a hand-built plain config. Only
  // the settings adapter runs with these synthetic flags, never a transport.
  let coldSettings;
  await root.plugin({ Config: plugin.Config, apply(_ctx, config) {
    coldSettings = plugin.createSettingsScope({ settings: {} }, 'dsh-cindy-host', config).get();
  } }, { transportEnabled: true, remoteControlEnabled: true, deviceName: 'cold-start' });
  assert.equal(coldSettings.transportEnabled, true);
  assert.equal(coldSettings.remoteControlEnabled, true);
  assert.equal(coldSettings.deviceName, 'cold-start');
  passed('packed plugin reads saved settings before the first settings event');
  await root.plugin(Loader, { baseUrl: anchor.href });
  for (const [id, name, config] of [
    ...(boundData ? [['session-data', 'dsh-session-data-persisted']] : []),
    ['sessions', splitSurface ? 'dsh-session-store' : 'dsh-session'],
    ['session-projections', 'dsh-session-projection'],
    ['agents', 'dsh-agent'],
    ['skills', 'dsh-skill'],
    ['presets', 'dsh-agent-preset-registry', { default: 'compat' }],
  ]) await root.loader.create({ id, name: pathToFileURL(requireRuntime.resolve(`@deepseek-ai/${name}`)).href, ...(config ? { config } : {}) });
  await root.loader.await();
  for (const name of ['sessions', 'sessionProjections', 'agents', 'skills', 'agentPresets']) assert.ok(root.get(name), `Missing live alpha service: ${name}`);
  passed('real DSH Cordis Loader activates Session, projections, Agents, skills and preset registry');

  const sessionId = sessionApi.SessionId('compat-alpha');
  let session;
  if (boundData) {
    session = store.Session.fromData(await root.sessionData.create(sessionId), { mode: 'create' });
  } else if (splitSurface) {
    session = store.Session.fromData(new (await load('dsh-session-data')).ArraySessionData(
      sessionApi.checkSessionLog(sessionId, sessionApi.buildSessionHeader(sessionId), undefined, undefined, 'snapshot'),
    ), { mode: 'create' });
  } else {
    session = sessionApi.Session.create(sessionId);
  }
  const user = session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'alpha prompt' }], source: { kind: 'user', rpcId: 'alpha-input' } }), { surfaceOp: 'append' });
  assert.equal(promptRpcIdOf(user), 'alpha-input');
  assert.equal(foldSessionEvent(user, { sessionId: session.id }).length, 1);
  const assistant = session.append('assistant/message', { turn: 1, step: 1, message: createAssistantMessage({ content: [{ type: 'text', text: 'alpha answer' }] }), stream: [] }, { surfaceOp: 'append' });
  assert.equal(foldSessionEvent(assistant, { sessionId: session.id }).length, 1);
  const events = session.snapshotEvents();
  const liveNodes = surface.foldSurface(events).nodes;
  assert.ok(liveNodes.includes(user.seq) && liveNodes.includes(assistant.seq));
  assert.equal(durableInputEvidence(events, session.id).users[0].clientId, 'alpha-input');
  passed('real DSH Session events fold into Cindy rows and preserve durable input identity');

  const providerFile = join(fixtureDir, 'skill-provider.mjs');
  await writeFile(providerFile, `export const inject = ['skills'];\nexport function apply(ctx) { ctx.effect(() => ctx.skills.register({ name: 'alpha-scoped', description: 'Scoped smoke skill', content: 'Test only', source: 'runtime' })); }\n`);
  const unregister = await root.agentPresets.register({ id: 'compat', plugins: [{ name: pathToFileURL(providerFile).href }] });
  try {
    assert.equal(typeof root.agentPresets.standingKeyFor, 'undefined');
    assert.ok(!(await root.skills.list()).some(skill => skill.name === 'alpha-scoped'), 'preset skill must not leak globally');
    root.provide('sessionController', { resolveAgent() { assert.fail('draft lookup must not activate an Agent'); } });
    const seam = plugin.buildDshSource(root, 'sessionController');
    const skills = await seam.palette.skills({ cwd: fixtureDir });
    assert.ok(skills.some(skill => skill.name === 'alpha-scoped'), 'draft must see default preset skills through acquireScope');
    assert.equal(root.agents.list().length, 0);
    passed('packed plugin reads an actual DSH preset-scoped skill without starting an Agent');
  } finally { await unregister(); }

  // Settings provider is deliberately a port fixture: this tests actual Loader
  // Config parsing and plugin mount, not profile persistence or Web rendering.
  root.provide('settings', { configure: () => () => {}, describe: () => [] });
  // Mount through the published package entry (package.json `exports["."]`),
  // which is what a host imports; it re-exports this same `src/dsh-plugin.js`.
  const id = await root.loader.create({ id: 'dsh-cindy-host', name: pathToFileURL(requirePlugin.resolve('dsh-cindy-host')).href, config: { transportEnabled: false } });
  await root.loader.await();
  const entry = root.loader.resolve(id);
  assert.ok(entry.fiber);
  assert.equal(entry.fiber.error, undefined);
  assert.equal(entry.fiber.state, 2, 'plugin must be ACTIVE, not merely registered');
  passed('packed plugin Config parses and mounts under actual DSH Cordis/Schemastery');
} finally {
  await root.fiber.dispose();
}
console.log(`${count}/${count} ${version} core-contract checks passed (no Web, profile persistence, relay or handset acceptance claimed)`);
