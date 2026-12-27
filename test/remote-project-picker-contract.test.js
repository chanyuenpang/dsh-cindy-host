import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createChannelRouter } from '../src/cindy-channels.js';
import { buildDshSource, capabilityProvider } from '../src/dsh-plugin.js';

const CHANNEL = 'local-db:recent-workdirs:list';
const makeRequest = (channel = CHANNEL, args = []) => ({ id: 'project-picker', src: 'desktop', kind: 'invoke', payload: { channel, args } });
const noSessionRead = () => assert.fail('the workspace picker never enumerates sessions');
const project = (name, updatedAt) => ({ path: resolve('test-projects', name), updatedAt });
const early = '2026-12-01T06:00:00.000Z';
const late = '2026-12-10T06:00:00.000Z';

function fixture() {
  const rows = [project('older', early), project('empty-project', late)];
  Object.defineProperties(rows[1], {
    sessionIds: { get: noSessionRead },
    status: { value: () => assert.fail('reading the registry must not probe files') },
    privateConfig: { value: 'not for the controller', enumerable: true },
  });
  const services = {
    sessionController: { list: noSessionRead },
    sessionQuery: { listSessions: noSessionRead },
    workspaceRegistry: { list: () => rows, delete: () => assert.fail('project delete is not supported') },
  };
  const ctx = {
    get: name => services[name], on: () => () => {}, effect: fn => fn(),
    inject(names, fn) { if (names.every(name => services[name])) fn(ctx); return () => {}; },
  };
  const source = buildDshSource(ctx, 'sessionController');
  const router = createChannelRouter({ listSessions: noSessionRead, subscribers: new Set(),
    resolveCapabilities: () => capabilityProvider(source) });
  return { rows, services, router };
}

test('desktop project directory comes from native registered workspaces, not session history', async () => {
  const { rows, router } = fixture();
  const reply = await router(makeRequest());
  assert.deepEqual(reply.payload, { ok: true, result: [
    { path: rows[1].path, lastUsedAt: late }, { path: rows[0].path, lastUsedAt: early },
  ] });
  assert.equal(rows[0].updatedAt, early, 'do not reorder the native registry');
  rows.splice(0, rows.length);
  assert.deepEqual((await router(makeRequest())).payload, { ok: true, result: [] }, 'a truly empty registry is a successful empty picker');
});

test('environment-backed workspaces expose only the main directory, never a stale legacy path', async () => {
  const { services, router } = fixture();
  const path = resolve('main-project');
  services.workspaceRegistry.list = () => [{ defaultEnvironmentId: 'env1', updatedAt: early, get path() { assert.fail('legacy path read'); } }];
  services.workspaceRegistry.environments = { mainDirectory(id) { assert.equal(id, 'env1'); return path; } };
  assert.deepEqual((await router(makeRequest())).payload, { ok: true, result: [{ path, lastUsedAt: early }] });
  delete services.workspaceRegistry.environments;
  assert.equal((await router(makeRequest())).payload.error.code, 'NOT_AVAILABLE');
});

test('project directory refusal stays distinct from empty; it never probes or removes an arbitrary path', async () => {
  const { services, router } = fixture();
  const errorCode = async (...args) => (await router(makeRequest(...args))).payload.error?.code;
  assert.equal(await errorCode(CHANNEL, [{ path: 'private' }]), 'BAD_REQUEST');
  assert.equal(await errorCode(CHANNEL, { path: 'private' }), 'BAD_REQUEST');
  assert.equal(await errorCode('local-db:recent-workdirs:remove', [{ path: 'private' }]), 'CHANNEL_NOT_ALLOWED');
  assert.equal(await errorCode('sidebar-settings:get-project-aliases'), 'CHANNEL_NOT_ALLOWED');
  services.workspaceRegistry.list = () => [{ path: 'relative', updatedAt: late }];
  assert.equal(await errorCode(), 'NOT_AVAILABLE');
  services.workspaceRegistry.list = () => { throw new Error('private path'); };
  const failure = (await router(makeRequest())).payload;
  assert.equal(failure.error.code, 'NOT_AVAILABLE');
  assert.doesNotMatch(failure.error.message, /private path/);
  delete services.workspaceRegistry;
  assert.equal(await errorCode(), 'NOT_AVAILABLE');
});

test('Host invoke result is accepted by the real Cindy remote project loader', {
  skip: !process.env.CINDY_SOURCE_ROOT && 'Set CINDY_SOURCE_ROOT to run the Cindy consumer',
}, async () => {
  const cindy = pathToFileURL(resolve(process.env.CINDY_SOURCE_ROOT) + '/').href;
  const loader = cindy + 'apps/desktop/src/renderer/components/new-chat/remoteExistingProjects.ts';
  const shared = cindy + 'packages/maker-shared/src/';
  const fakeEnvironment = 'data:text/javascript,' + encodeURIComponent(`
    const owner = {}; export const getDataOwnerGeneration = () => owner;
    export const remoteProjectsStore = { getDeviceLifecycleEpoch: () => 0 };
  `);
  const targets = {
    '@/features/cc-agent/lib/projectGrouping': cindy + 'apps/desktop/src/shared/projectDisplayName.ts',
    '@/contexts/dataOwnerGeneration': fakeEnvironment,
    '@/features/device-link/remoteProjectsStore': fakeEnvironment,
    '@cindy/maker-shared/device-link-contract': shared + 'deviceLinkContract.ts',
  };
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL === loader && targets[specifier]) return next(targets[specifier], context);
    if (context.parentURL?.startsWith(shared) && specifier.startsWith('./') && specifier.endsWith('.js')) {
      return next(new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href, context);
    }
    return next(specifier, context);
  } });
  const { rows, router } = fixture();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    const { loadDeviceLinkExistingProjects } = await import(loader);
    let disabled = true;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { electronAPI: { deviceLink: {
      async invoke(device, channel, args) {
        assert.equal(device, 'host'); assert.equal(channel, CHANNEL); assert.deepEqual(args, []);
        const payload = JSON.parse(JSON.stringify((await router(makeRequest(disabled ? channel + '-old' : channel, args))).payload));
        if (!payload.ok) throw Object.assign(new Error(payload.error.message), { code: payload.error.code });
        return payload.result;
      },
    } } } });
    await assert.rejects(loadDeviceLinkExistingProjects('host'), { code: 'CHANNEL_NOT_ALLOWED' });
    disabled = false;
    assert.deepEqual(await loadDeviceLinkExistingProjects('host'), [
      { path: rows[1].path, name: 'empty-project' }, { path: rows[0].path, name: 'older' },
    ]);
  } finally {
    hooks.deregister();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  }
});
