/**
 * Isolated release gate for dsh-cindy-host.
 *
 * Packs the current working tree, installs the newest DSH peer declared in
 * package.json into a throwaway npm project, then verifies:
 *   - the packed plugin against the real DSH SDK with tools/dsh-compat-smoke.mjs;
 *   - a fresh DSH home/profile accepts the packed tarball through the native
 *     plugin installer, composes it, and loads it in a loopback Web process.
 *
 * No production profile, account, relay, or device is used. The gate owns and
 * stops every process it starts.
 *
 *   node tools/verify-dsh-release.mjs [--dsh <exact-version>] [--keep]
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : fallback;
};
const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
const dshVersion = option('--dsh', null) ?? manifest.peerDependencies['@deepseek-ai/dsh-session'].split(' || ').at(-1);
const keep = argv.includes('--keep');
const artifact = option('--artifact', null);
const registryInstall = argv.includes('--registry-install');
const digest = option('--sha256', null);
if (artifact || registryInstall || digest) {
  assert.ok(artifact && /^[0-9a-f]{64}$/.test(digest ?? ''), 'frozen artifact mode requires --artifact and --sha256');
}
assert.ok(dshVersion, 'could not determine a DSH version from package.json');

const work = mkdtempSync(join(tmpdir(), 'dsh-release-gate-'));
const logs = join(work, 'logs');
mkdirSync(logs, { recursive: true });
const anonymousNpmrc = join(work, 'anonymous.npmrc');
writeFileSync(anonymousNpmrc, 'registry=https://registry.npmjs.org\n', { flag: 'wx' });

function npmCommand() {
  if (process.env.npm_execpath && /npm-cli\.js$/i.test(process.env.npm_execpath)) {
    return { command: process.execPath, args: [process.env.npm_execpath], shell: false };
  }
  const candidate = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (existsSync(candidate)) return { command: process.execPath, args: [candidate], shell: false };
  return { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: [], shell: process.platform === 'win32' };
}

function isolatedEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(ACTIONS_|DSH_|CINDY_|OPENAI_|ANTHROPIC_|AZURE_|GH_|GITHUB_|NPM_CONFIG_|NPM_TOKEN$|NODE_AUTH_TOKEN$)/i.test(key)) delete env[key];
  }
  if (process.versions.electron || process.env.ELECTRON_RUN_AS_NODE === '1') env.ELECTRON_RUN_AS_NODE = '1';
  Object.assign(env, { NPM_CONFIG_REGISTRY: 'https://registry.npmjs.org', NPM_CONFIG_USERCONFIG: anonymousNpmrc });
  if (process.platform !== 'win32') Object.assign(env, { npm_config_registry: 'https://registry.npmjs.org', npm_config_userconfig: anonymousNpmrc });
  return Object.assign(env, extra);
}

function run(label, command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: isolatedEnv(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 15 * 60_000,
    shell: false,
    ...options,
  });
  const file = join(logs, `${label}.log`);
  writeFileSync(file, `${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  const tail = `${result.stderr ?? ''}\n${result.stdout ?? ''}`.trim().split(/\r?\n/).slice(-12).join('\n');
  assert.equal(result.status, 0, `${label} failed with exit ${result.status}; see ${file}${tail ? `\n${tail}` : ''}`);
  return result;
}

function hashTree(root) {
  const map = new Map();
  const walk = current => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) map.set(relative(root, full).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(root);
  return map;
}

let child;
let passed = false;
try {
  const npm = npmCommand();
  console.log(`release gate: dsh=${dshVersion} plugin=${manifest.version}`);
  const packDir = join(work, 'pack');
  mkdirSync(packDir);
  let tarball;
  if (artifact) {
    tarball = resolve(artifact);
    assert.equal(createHash('sha256').update(readFileSync(tarball)).digest('hex'), digest, 'frozen artifact SHA-256 mismatch');
  } else {
    run('pack', npm.command, [...npm.args, 'pack', '--pack-destination', packDir], { shell: npm.shell });
    const tarballs = readdirSync(packDir).filter(name => name.endsWith('.tgz'));
    assert.equal(tarballs.length, 1, `expected one packed tarball, got ${tarballs.length}`);
    tarball = join(packDir, tarballs[0]);
  }

  const runtime = join(work, 'runtime');
  mkdirSync(runtime);
  writeFileSync(join(runtime, 'package.json'), JSON.stringify({ name: 'dsh-release-gate-runtime', private: true, type: 'module' }, null, 2));
  run('runtime-install', npm.command, [...npm.args, 'install', '--no-audit', '--no-fund', `@deepseek-ai/dsh@${dshVersion}`], { cwd: runtime, shell: npm.shell });
  const cliRoot = join(runtime, 'node_modules/@deepseek-ai/dsh');
  assert.equal(JSON.parse(readFileSync(join(cliRoot, 'package.json'), 'utf8')).version, dshVersion);
  run('extract-plugin', 'tar', ['-xzf', tarball, '-C', runtime]);
  const pluginDir = join(runtime, 'plugin');
  renameSync(join(runtime, 'package'), pluginDir);
  assert.equal(JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')).version, manifest.version);

  const smoke = run('compat-smoke', process.execPath, [join(repoRoot, 'tools/dsh-compat-smoke.mjs'), '--runtime', runtime, '--plugin', pluginDir]);
  process.stdout.write(smoke.stdout);
  assert.match(smoke.stdout, /8\/8 .*core-contract checks passed/);
  console.log(`PASS dsh ${dshVersion}: real SDK smoke`);

  const cli = join(cliRoot, 'lib/bin.js');
  const home = join(work, 'home');
  const workspace = join(work, 'workspace');
  const profile = 'releasegate';
  const profileDir = join(home, 'profiles', profile);
  mkdirSync(home, { recursive: true });
  mkdirSync(workspace, { recursive: true });
  const dshEnv = isolatedEnv({ DSH_HOME: home, DSH_PROFILE: profile, DSH_PROFILE_DIR: profileDir });
  run('compose-base', process.execPath, [cli, '--profile', profile, '--from-default-profile', 'web', '--dump-config'], { cwd: workspace, env: dshEnv });
  const installSpec = registryInstall ? `${manifest.name}@${manifest.version}` : tarball;
  run('install-plugin', process.execPath, [cli, 'plugin', '--profile', profile, 'add', installSpec], { cwd: workspace, env: dshEnv });
  const compose = run('compose-plugin', process.execPath, [cli, '--profile', profile, '--dump-config'], { cwd: workspace, env: dshEnv });
  assert.match(compose.stdout, /dsh-cindy-host/);
  const installed = join(profileDir, 'node_modules', manifest.name);
  assert.equal(JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version, manifest.version);
  const candidateFiles = hashTree(pluginDir);
  const installedFiles = hashTree(installed);
  assert.equal(installedFiles.size, candidateFiles.size, 'installed file count differs from packed tarball');
  for (const [file, hash] of candidateFiles) assert.equal(installedFiles.get(file), hash, `installed ${file} differs from packed tarball`);
  const corePeers = join(profileDir, 'node_modules/@deepseek-ai');
  assert.ok(!existsSync(corePeers) || readdirSync(corePeers).length === 0, 'profile-local DSH SDK must be empty');
  assert.ok(JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')).dsh.profile.bundles.includes(manifest.name));
  console.log(`PASS dsh ${dshVersion}: native ${registryInstall ? 'exact registry' : 'tarball'} install, compose, ${installedFiles.size}-file identity, host-owned peers`);

  const fixtureProject = join(work, 'release-only-project');
  mkdirSync(fixtureProject);
  const seed = join(work, 'seed-workspace.mjs');
  const overlay = join(work, 'seed.yml');
  writeFileSync(seed, `export const inject = ['workspaceRegistry'];
export async function apply(ctx) { await ctx.workspaceRegistry.create(${JSON.stringify(fixtureProject)}, 'Release gate empty project'); }
`);
  writeFileSync(overlay, `- id: ui-cua
  config:
    enabled: false
- id: dsh-cindy-host
  config:
    transportEnabled: false
    remoteControlEnabled: false
- insert:
    - id: release-gate-seed-workspace
      name: ${JSON.stringify(pathToFileURL(seed).href)}
`);
  const webLog = join(logs, 'web.log');
  const fd = openSync(webLog, 'wx');
  child = spawn(process.execPath, [cli, '--profile', profile, '--patch', overlay, '--no-open', '--port', '0'], {
    cwd: workspace, env: dshEnv, stdio: ['ignore', fd, fd],
  });
  closeSync(fd);
  let spawnError;
  child.on('error', error => { spawnError = error; });
  const fetchLocal = (url, opts) => fetch(url, { signal: AbortSignal.timeout(3500), ...opts });
  let status;
  let base;
  let headers;
  const deadline = Date.now() + 90_000;
  while (!status && Date.now() < deadline) {
    if (spawnError) throw spawnError;
    assert.equal(child.exitCode, null, `isolated Web exited; see ${webLog}`);
    const text = readFileSync(webLog, 'utf8');
    for (const match of text.matchAll(/http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d*(?:\/\?token=[A-Za-z0-9._~-]+)?/g)) {
      const url = new URL(match[0]);
      try {
        let sessionHeaders = {};
        if (url.searchParams.has('token')) {
          const boot = await fetchLocal(url, { redirect: 'manual' });
          const cookie = boot.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
          sessionHeaders = cookie ? { Cookie: cookie } : { Authorization: `Bearer ${url.searchParams.get('token')}` };
        }
        const response = await fetchLocal(url.origin + '/api/dsh-cindy-host/status', { headers: sessionHeaders });
        if (response.ok) {
          status = await response.json();
          base = url.origin;
          headers = sessionHeaders;
          break;
        }
      } catch { /* listener not ready */ }
    }
    if (!status) await delay(300);
  }
  assert.ok(status, `isolated status endpoint not ready; see ${webLog}`);
  assert.equal(status.installed, true);
  assert.equal(status.status.pluginVersion, manifest.version);
  assert.equal(status.status.state, 'disconnected');
  assert.equal(status.diagnostics.dataSource, 'session-controller');
  assert.deepEqual(status.diagnostics.handlerErrors, []);
  const call = async (channel, args = []) => {
    const response = await fetchLocal(base + '/api/dsh-cindy-host/selftest', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', Origin: base },
      body: JSON.stringify({ channel, args }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).reply.payload;
  };
  const providers = await call('maker:provider:list');
  assert.equal(providers.ok, true, JSON.stringify(providers));
  assert.ok(Array.isArray(providers.result.providers) && Array.isArray(providers.result.providerOrder));
  const projects = await call('local-db:recent-workdirs:list');
  assert.equal(projects.ok, true, JSON.stringify(projects));
  const expectedProject = realpathSync.native(fixtureProject);
  const registeredProject = projects.result.some(row => {
    try { return realpathSync.native(row.path) === expectedProject; } catch { return row.path === fixtureProject; }
  });
  assert.ok(registeredProject, `registered empty project was not returned (got ${projects.result.length} rows)`);
  const page = await fetchLocal(base, { headers });
  assert.ok(page.ok);
  const html = await page.text();
  assert.match(html, /__DSH_BOOT__/);
  assert.match(html, /dsh-cindy-host/);
  console.log(`PASS dsh ${dshVersion}: Web activation, plugin status ${manifest.version}, provider and project reads, no handler errors`);
  console.log(`RELEASE_GATE_PASSED ${manifest.version} on DSH ${dshVersion}`);
  passed = true;
} finally {
  if (child && child.exitCode === null) {
    const done = once(child, 'exit');
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill();
    await Promise.race([done, delay(3000)]);
  }
  if (keep) console.log(`kept gate workdir: ${work}`);
  else if (passed) rmSync(work, { recursive: true, force: true });
  else console.log(`gate workdir kept for diagnostics: ${work}`);
}
