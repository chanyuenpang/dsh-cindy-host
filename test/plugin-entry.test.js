import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as diagnostic from '../src/plugin-load-diagnostic.js';
import { HOST_PLUGIN_VERSION } from '../src/host-version.js';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const importFresh = file => import(pathToFileURL(file).href);

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cindy-host-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Copy the entry with its two imports, and choose what `./dsh-plugin.js` is.
function entryCopy(t, pluginModule) {
  const dir = temp(t);
  for (const file of ['dsh-plugin-entry.js', 'plugin-load-diagnostic.js', 'host-version.js']) cpSync(join(src, file), join(dir, file));
  writeFileSync(join(dir, 'dsh-plugin.js'), pluginModule);
  return dir;
}

async function withEnv(values, run) {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function captureStderr(run) {
  const lines = [];
  const original = console.error;
  console.error = line => lines.push(String(line));
  try {
    return { result: await run(), lines };
  } finally {
    console.error = original;
  }
}

test('the package entry is the guarded wrapper, not the plugin module itself', () => {
  assert.equal(pkg.main, './src/dsh-plugin-entry.js');
  assert.equal(pkg.exports['.'], './src/dsh-plugin-entry.js');
  assert.equal(pkg.exports['./src/*'], './src/*');
  for (const target of [pkg.main, pkg.exports['.']]) assert.ok(statSync(join(src, '..', target)).isFile(), target);
});

test('the entry re-exports every export of src/dsh-plugin.js as the same value', async () => {
  const [entry, plugin] = await Promise.all([importFresh(join(src, 'dsh-plugin-entry.js')), importFresh(join(src, 'dsh-plugin.js'))]);
  assert.deepEqual(Object.keys(entry).sort(), Object.keys(plugin).sort());
  for (const key of Object.keys(plugin)) assert.equal(entry[key], plugin[key], key);
  assert.equal(entry.name, 'dsh-cindy-host');
  assert.equal(typeof entry.apply, 'function');
});

test('a module that throws while loading still fails the entry, and the failure is written to the DSH log', async t => {
  const dir = entryCopy(t, "throw new TypeError('fixture: DSH session surface is missing foldSurface');\n");
  const home = temp(t);
  process.env.SET_IN_THE_ENVIRONMENT_ONLY = 'fixture-secret-not-for-logs';
  t.after(() => { delete process.env.SET_IN_THE_ENVIRONMENT_ONLY; });
  const { result, lines } = await captureStderr(() => withEnv({ DSH_HOME: home }, async () => {
    const error = await importFresh(join(dir, 'dsh-plugin-entry.js')).then(() => null, reason => reason);
    // Written before the error is rethrown, so no timing assumption is needed.
    return { error, log: readFileSync(diagnostic.loadErrorLogPath(), 'utf8') };
  }));
  assert.equal(result.error?.name, 'TypeError');
  assert.match(result.error.message, /fixture: DSH session surface is missing foldSurface/);
  const log = result.log;
  assert.match(log, new RegExp(`^\\[[^\\]]+\\] dsh-cindy-host ${HOST_PLUGIN_VERSION.replace(/\\./g, '\\.')} failed to load\\n`));
  assert.match(log, new RegExp(`runtime: node ${process.version.replace(/\\./g, '\\.')}, ${process.platform}/${process.arch}`));
  assert.ok(log.includes(`entry: ${pathToFileURL(join(dir, 'dsh-plugin-entry.js')).href}`), 'names the entry that was loaded');
  assert.ok(log.includes('error: TypeError: fixture: DSH session surface is missing foldSurface'), 'names the error');
  // Stack frames name the module; how the URL and position are rendered differs between Node builds and Windows runners, so match loosely.
  assert.ok(/dsh-plugin\.js:\d+(?::\d+)?/.test(log), `keeps the stack and the module that threw; log was:\n${log}`);
  assert.ok(!log.includes('fixture-secret-not-for-logs'), 'never records the environment');
  // Node may emit its own warnings on stderr in the same window; only ours count.
  const ours = lines.filter(line => line.startsWith('[dsh-cindy-host]'));
  assert.equal(ours.length, 2);
  assert.equal(ours[0], '[dsh-cindy-host] plugin failed to load: TypeError: fixture: DSH session surface is missing foldSurface');
  assert.ok(ours[1].includes(join(home, 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME)));
});

test('a failing module never hides behind the wrapper: the error is thrown again, not swallowed', async t => {
  const dir = entryCopy(t, "export const name = 'dsh-cindy-host';\nexport const apply = () => {};\nthrow new RangeError('fixture: evaluation failed');\n");
  await captureStderr(() => withEnv({ DSH_HOME: temp(t) }, async () => {
    await assert.rejects(importFresh(join(dir, 'dsh-plugin-entry.js')), { name: 'RangeError', message: 'fixture: evaluation failed' });
  }));
});

test('the log keeps earlier failures and is replaced once it outgrows its bound', async t => {
  const logPath = join(temp(t), 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME);
  mkdirSync(dirname(logPath), { recursive: true });
  const error = new Error('fixture');
  await captureStderr(async () => diagnostic.reportPluginLoadFailure(error, { logPath }));
  await captureStderr(async () => diagnostic.reportPluginLoadFailure(new RangeError('second'), { logPath }));
  let log = readFileSync(logPath, 'utf8');
  assert.equal(log.match(/failed to load/g).length, 2);
  assert.ok(log.indexOf('error: Error: fixture') < log.indexOf('error: RangeError: second'), 'appends in order');

  writeFileSync(logPath, `${'x'.repeat(70 * 1024)}\n`);
  await captureStderr(async () => diagnostic.reportPluginLoadFailure(new RangeError('third'), { logPath }));
  log = readFileSync(logPath, 'utf8');
  assert.equal(log.match(/failed to load/g).length, 1);
  assert.match(log, /RangeError: third/);
  assert.ok(statSync(logPath).size < 4096);
});

test('a log that cannot be written still returns the original error', async t => {
  const dir = temp(t);
  const blocker = join(dir, 'file-not-a-directory');
  writeFileSync(blocker, 'occupied');
  const error = new Error('fixture');
  const { result, lines } = await captureStderr(async () => diagnostic.reportPluginLoadFailure(error, { logPath: join(blocker, 'logs', 'x.log') }));
  // The same object: the caller rethrows the host's error, not a wrapper.
  assert.equal(result, error);
  assert.equal(lines.filter(line => line.includes('could not be written')).length, 1);
});

test('a non-Error rejection is recorded verbatim', async () => {
  const record = diagnostic.formatLoadError('plain string failure', { now: new Date('2026-12-25T00:00:00.000Z'), version: '0.0.0-test' });
  assert.equal(record, '[2026-12-25T00:00:00.000Z] dsh-cindy-host 0.0.0-test failed to load\n'
    + `runtime: node ${process.version}, ${process.platform}/${process.arch}\n`
    + 'error: plain string failure\n\n');
});

test('the log lives under the DSH home, honouring the DSH_HOME override', () => {
  const home = process.platform === 'win32' ? 'C:\\Users\\fixture' : '/home/fixture';
  assert.equal(diagnostic.loadErrorLogPath({ env: {}, home }), join(home, '.dsh', 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME));
  const override = process.platform === 'win32' ? 'D:\\DSH data' : '/srv/dsh';
  assert.equal(diagnostic.loadErrorLogPath({ env: { DSH_HOME: `  ${override}  ` }, home }), join(override, 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME));
  assert.equal(diagnostic.loadErrorLogPath({ env: { DSH_HOME: '  ' }, home }), join(home, '.dsh', 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME));
  // A relative override is resolved from the working directory, as DSH does.
  const relative = diagnostic.loadErrorLogPath({ env: { DSH_HOME: join('..', 'dsh-alt') }, home });
  assert.equal(relative, join(resolve('..', 'dsh-alt'), 'logs', 'dsh-cindy-host', diagnostic.LOG_FILE_NAME));
});
