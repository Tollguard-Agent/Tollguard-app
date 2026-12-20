import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { hash } from 'node:crypto'
import assert from 'node:assert/strict'

const cdn=process.argv[2]==='cloudflare'
assert.ok(process.argv.length===2 || (cdn && process.argv.length===3))
const folder='evidence/m1/m10'
const suite='apps/signer/test/sponsorship.test.mjs'
const sources=[suite,'apps/signer/test/m10-proxy.mjs','infra/nginx/nginx.conf','infra/nginx/compose.yaml','infra/cloudflare/m10.yml']
const pattern='response lost twice|M05 ·| race ·|M09.1 ·|^M10 recovery'
const docker=(...args)=>execFileSync('docker',['compose','-f','infra/nginx/compose.yaml',...args],{stdio:'inherit'})
const run=(target)=>{
  const env={...process.env,NO_COLOR:'1'}
  delete env.M10_TARGET
  if(target!=='resilience') env.M10_TARGET=target
  const out=execFileSync(process.execPath,['--use-system-ca','--test','--test-reporter=spec',
    '--test-name-pattern='+(env.M10_TARGET?'^M10 '+target+' ':pattern),suite],{env,encoding:'utf8'})
  const count=Number(out.match(/ℹ pass (\d+)/)?.[1])
  assert.ok(env.M10_TARGET?count===8:count>=17)
  assert.match(out,/ℹ fail 0/)
  assert.match(out,/ℹ skipped 0/)
  const metadata={target,utc:new Date().toISOString(),node:process.version,
    base:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    sha256:Object.fromEntries(sources.map(s=>[s,hash('sha256',readFileSync(s))]))}
  mkdirSync(folder,{recursive:true})
  writeFileSync(folder+'/'+target+'.log',JSON.stringify(metadata)+'\n'+out)
  console.log(target,count)
}
if (cdn) run('cloudflare')
else {
  run('resilience')
  run('origin')
  try {
    docker('up','--wait','-d')
    run('nginx')
  } finally { docker('down') }
}
