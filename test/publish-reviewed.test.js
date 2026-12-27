import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const script = fileURLToPath(new URL('../tools/publish-reviewed.mjs',import.meta.url));
const bytes = Buffer.from('synthetic artifact');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const integrity = 'sha512-'+createHash('sha512').update(bytes).digest('base64');
function fixture(scenario) {
  const dir = mkdtempSync(join(tmpdir(),'publish-review-test-')); const v='0.1.58'; const target='0.3.0-rc.5';
  try {
    mkdirSync(join(dir,'doc/releases'),{recursive:true});
    writeFileSync(join(dir,'package.json'),JSON.stringify({name:'dsh-cindy-host',version:v,peerDependencies:{'@deepseek-ai/dsh-session':target}}));
    writeFileSync(join(dir,`doc/releases/${v}.json`),JSON.stringify({version:v,sha256,integrity,previousLatest:'0.1.57',targets:scenario==='no-target'?[]:[target]}));
    writeFileSync(join(dir,'events'),'');
    const preload = `import cp from 'node:child_process'; import {syncBuiltinESMExports} from 'node:module'; import {appendFileSync} from 'node:fs';
const scenario=${JSON.stringify(scenario)}, sri=${JSON.stringify(integrity)}, v='0.1.58', tag='verify-0-1-58-123';
const tags={latest:scenario==='newer'?'0.1.59':'0.1.57','another-tag':'0.1.40'},versions={};
if(scenario==='collision') versions[v]={dist:{integrity:'wrong'}}; if(scenario==='resume'){versions[v]={dist:{integrity:sri}};tags[tag]=v;}
let interrupted=false;
globalThis.fetch=async url=>{if(String(url).startsWith('https://github.com/'))return new Response('synthetic artifact');if(url!=='https://registry.npmjs.org/dsh-cindy-host')throw Error('unexpected URL');
if(scenario==='read-disconnect' && versions[v] && !interrupted){interrupted=true;throw TypeError('fetch failed');}
return Response.json({name:'dsh-cindy-host',versions,'dist-tags':tags});};
cp.spawnSync=(_,args)=>{const log=s=>appendFileSync('events',s+'\\n');if(args[0]==='tools/verify-dsh-release.mjs'){const registry=args.includes('--registry-install');log(registry?'verify-registry':'verify-artifact');return {status:registry&&scenario==='bad-install'?1:0};}if(args[0]!=='dummy-cli')throw Error('unexpected executable');
if(args[1]==='publish'){if(!args[2].endsWith('.tgz')||args[args.indexOf('--tag')+1]!==tag)throw Error('wrong artifact or tag');log('publish');versions[v]={dist:{integrity:sri}};tags[tag]=v;return {status:scenario==='lost-reply'?1:0};}
if(args[1]==='dist-tag'&&args[2]==='add'&&args[3]==='dsh-cindy-host@'+v&&args[4]==='latest'){log('promote');tags.latest=v;return {status:0};}
if(args[1]==='dist-tag'&&args[2]==='rm'&&args[3]==='dsh-cindy-host'&&args[4]===tag){log('cleanup');delete tags[tag];return {status:0};}throw Error('unexpected invocation');};syncBuiltinESMExports();`;
    const mock=join(dir,'offline.mjs');writeFileSync(mock,preload);
    const env={SystemRoot:process.env.SystemRoot??'',TMP:dir,TEMP:dir,TMPDIR:dir,GITHUB_REPOSITORY:'chanyuenpang/dsh-cindy-host',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ID:'123',PUBLISH_NPM_CLI:'dummy-cli'};
    const p=spawnSync(process.execPath,['--import',pathToFileURL(mock).href,script],{cwd:dir,env,encoding:'utf8',timeout:10000});
    assert.ifError(p.error); return {success:p.status===0,events:readFileSync(join(dir,'events'),'utf8').trim().split('\n').filter(Boolean)};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
for(const [scenario,success,events] of [
  ['new',true,['verify-artifact','publish','verify-registry','promote','cleanup']],
  ['lost-reply',true,['verify-artifact','publish','verify-registry','promote','cleanup']],
  ['read-disconnect',true,['verify-artifact','publish','verify-registry','promote','cleanup']],
  ['resume',true,['verify-artifact','verify-registry','promote','cleanup']],
  ['bad-install',false,['verify-artifact','publish','verify-registry']],
  ['newer',false,['verify-artifact']],['collision',false,['verify-artifact']],['no-target',false,[]],
]) test(`release transitions: ${scenario}`,()=>assert.deepEqual(fixture(scenario),{success,events}));
