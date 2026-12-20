import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { existsSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const dir='apps/signer/test/'
const suite=dir+'sponsorship.test.mjs'
const guard=dir+'m10-loopback.mjs'
const files=[suite,guard,dir+'m10-cutover.mjs',dir+'m10-proxy.mjs',dir+'strict-simnet.mjs',
  'packages/storage/migrations/008_retired_purchases.sql','packages/storage/src/index.ts','scripts/m10-independence.mjs']
const out=execFileSync(process.execPath,['--import','./'+guard,'--test','--test-isolation=none','--test-reporter=spec',
  '--test-name-pattern=^(M10b cutover|M10 origin|S05 |BYOS · the holder|T05 )',suite],
  {env:{...process.env,M10_TARGET:'origin',NO_COLOR:'1'},encoding:'utf8'})
assert.match(out,/ℹ pass 13\b/)
assert.match(out,/ℹ skipped 0/)
assert.match(out,/M10b TCP: blocked 4 probes/)
const info={utc:new Date().toISOString(),node:process.version,
  clarinet:execFileSync('clarinet',['--version'],{encoding:'utf8'}).trim(),
  base:existsSync('.git')?execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim():null,
  sha256:Object.fromEntries(files.map(f=>[f,hash('sha256',readFileSync(f))]))}
mkdirSync('evidence/m1/m10',{recursive:true})
writeFileSync('evidence/m1/m10/independence.log',JSON.stringify(info)+'\n'+out)
console.log(out.split('\n').filter(line=>!line.includes('"step"')).join('\n'))
