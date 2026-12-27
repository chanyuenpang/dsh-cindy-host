// Run only from publish.yml after CI gates. No workspace pack, secret handling, or unpublish.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const registry = 'https://registry.npmjs.org';
const name = 'dsh-cindy-host';
const repo = 'chanyuenpang/dsh-cindy-host';
const env = process.env;
assert.equal(env.GITHUB_REPOSITORY, repo);
const pkg = JSON.parse(readFileSync('package.json'));
const v = pkg.version, stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
assert.equal(pkg.name, name); assert.match(v, stable);
assert.ok([`refs/tags/v${v}`, 'refs/heads/main'].includes(env.GITHUB_REF));
assert.match(env.GITHUB_RUN_ID ?? '', /^\d+$/);
const tag = `verify-${v.replaceAll('.', '-')}-${env.GITHUB_RUN_ID}`;
const review = JSON.parse(readFileSync(`doc/releases/${v}.json`));
assert.equal(review.version, v); assert.match(review.sha256, /^[0-9a-f]{64}$/);
assert.match(review.previousLatest, stable);
const prior = review.previousLatest.split('.').map(BigInt); const next = v.split('.').map(BigInt);
const first = next.findIndex((n,i) => n !== prior[i]); assert.ok(first >= 0 && next[first] > prior[first], 'latest would not advance');
assert.ok(Array.isArray(review.targets) && review.targets.length > 0 && new Set(review.targets).size === review.targets.length);
for (const target of review.targets) {
  assert.ok(pkg.peerDependencies['@deepseek-ai/dsh-session'].split(' || ').includes(target));
}
const file = `${name}-${v}.tgz`;
const artifact = join(mkdtempSync(join(tmpdir(), 'reviewed-publish-')), file);
const asset = await fetch(`https://github.com/${repo}/releases/download/v${v}/${file}`, { signal: AbortSignal.timeout(60000) });
assert.equal(asset.status, 200); const bytes = Buffer.from(await asset.arrayBuffer());
assert.equal(createHash('sha256').update(bytes).digest('hex'), review.sha256);
const sri = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
assert.equal(review.integrity, sri); writeFileSync(artifact, bytes, { flag:'wx' });
// A long installation gate can outlive the registry's idle connection. Retry
// only interrupted metadata reads, never a write or a rejected identity check.
async function metadata() {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${registry}/${name}`, { cache:'no-store', headers: { connection: 'close' }, signal:AbortSignal.timeout(20000) });
      assert.equal(res.status, 200);
      return await res.json();
    } catch (error) {
      if (attempt >= 3 || !(error instanceof TypeError || error.name === 'TimeoutError')) throw error;
      await delay(1000 * (attempt + 1));
    }
  }
}
const state = async () => {
  const r = await metadata(); assert.equal(r.name,name);
  const tags = r['dist-tags']; assert.ok(tags.latest === review.previousLatest || tags.latest === v, 'latest changed; inspect before continuing');
  const dist = r.versions[v]?.dist; if (dist) assert.equal(dist.integrity,sri,'immutable version collision');
  return { tags, dist };
};
const command = (args) => {
  const p = spawnSync(process.execPath,args,{stdio:'inherit',timeout:900000});
  if (p.error) throw p.error; return p.status === 0;
};
const cli = env.PUBLISH_NPM_CLI; assert.ok(cli);
const npm = (...args) => command([cli,...args,'--registry',registry]);
const gate = (target, installed) => assert.ok(command(['tools/verify-dsh-release.mjs','--artifact',artifact,'--sha256',review.sha256,'--dsh',target,...(installed ? ['--registry-install']:[])]));
const awaitState = async (test) => {
  const deadline = Date.now() + 10 * 60_000;
  do {
    const s = await state();
    if (test(s)) return s;
    await delay(5000);
  } while (Date.now() < deadline);
  throw Error('registry state uncertain; inspect or re-run this same workflow run, do not publish again blindly');
};
for (const target of review.targets) gate(target,false);
let s = await state();
if (!s.dist) {
  assert.equal(s.tags.latest,review.previousLatest); assert.equal(s.tags[tag],undefined);
  // Irrespective of the CLI exit, read back before deciding whether anything changed.
  npm('publish',artifact,'--ignore-scripts','--tag',tag,'--access','public','--provenance');
  s = await awaitState(({dist,tags}) => dist && tags[tag] === v);
}
if(s.tags.latest !== v) assert.equal(s.tags[tag],v,'unowned staging tag: resume originating run');
for(const target of review.targets) gate(target,true);
s = await state(); assert.ok(s.dist);
if(s.tags.latest !== v) {
  assert.equal(s.tags[tag],v); npm('dist-tag','add',`${name}@${v}`,'latest');
  s = await awaitState(({tags}) => tags.latest === v);
}
if(s.tags[tag] === v) {
  const check = await state(); assert.equal(check.tags.latest,v); assert.equal(check.tags[tag],v);
  npm('dist-tag','rm',name,tag); await awaitState(({tags}) => tags.latest === v && !Object.hasOwn(tags,tag));
}
console.log(`Verified npm latest ${name}@${v}; integrity ${sri}`);
