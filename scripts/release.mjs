import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,readdirSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const read=p=>readFileSync(p,'utf8')
const json=p=>JSON.parse(read(p))
const run=(cmd,args,cwd=process.cwd())=>execFileSync(cmd,args,{cwd,encoding:'utf8',timeout:150000})
const version=json('packages/sdk/package.json').version
const output=resolve('.cache/release',version)
assert.match(version,/^\d+\.\d+\.\d+$/)
const names=['protocol','sdk','express','hono']
const manifest={version,license:'Apache-2.0',node:process.version,lockSha256:hash('sha256',read('pnpm-lock.yaml')),packages:[]}
const files=[]
const previous=/^# From (\S+) to Tollguard/.exec(read('MIGRATION.md'))[1].toLowerCase()
function check(content){
  assert.ok(!content.includes('@tollguard/'), 'Private or obsolete scope in public package')
  assert.ok(!content.toLowerCase().includes(previous),'previous product name')
  assert.doesNotMatch(content,/-----BEGIN [A-Z ]*PRIVATE KEY-----|npm_[a-zA-Z0-9]{30,}|gh[pousr]_[a-zA-Z0-9]{30,}|\.secrets\/|\/Users\/|workspace:|file:\/\//)
}
mkdirSync(output,{recursive:true})
for(const name of names){
  const dir='packages/'+name
  const filename='tollguard-stacks-'+name+'-'+version+'.tgz'
  const path=join(output,filename)
  run('pnpm',['pack','--pack-destination',output],dir)
  const entries=run('tar',['-tzf',path]).trim().split('\n').sort()
  const content=entry=>run('tar',['-xOzf',path,'package/'+entry])
  const pkg=JSON.parse(content('package.json'))
  assert.equal(pkg.name,'@tollguard-stacks/'+name)
  assert.equal(pkg.version,version)
  assert.equal(pkg.license,manifest.license)
  assert.equal(pkg.publishConfig.access,'public')
  assert.ok(!pkg.private && !pkg.bin)
  assert.deepEqual(Object.keys(pkg.scripts),['build'])
  for(const [dep,v] of Object.entries(pkg.dependencies??{}))
    if(dep.startsWith('@tollguard-stacks/'))assert.equal(v,version)
  assert.equal(content('LICENSE'),read('LICENSE'))
  const allowed=['package.json','README.md','LICENSE']
  for(const file of readdirSync(dir+'/src')){
    assert.match(file,/^[a-z0-9-]+\.ts$/)
    for(const ext of ['.js','.d.ts'])allowed.push('dist/'+file.slice(0,-3)+ext)
  }
  assert.deepEqual(entries,allowed.map(x=>'package/'+x).sort())
  for(const file of allowed)check(content(file))
  files.push(path)
  manifest.packages.push({name:pkg.name,filename,sha256:hash('sha256',readFileSync(path)),entries})
}
const temp=mkdtempSync(join(tmpdir(),'tg-consumer-'))
try {
  writeFileSync(join(temp,'package.json'),JSON.stringify({private:true,type:'module'}))
  const pinned=['express','hono','typescript','@types/node'].map(name=>name+'@'+json('node_modules/'+name+'/package.json').version)
  run('npm',['install','--ignore-scripts','--no-audit','--no-fund','--no-package-lock','--no-update-notifier',...files,...pinned],temp)
  const sample=`import express from 'express'
import { Hono } from 'hono'
import * as e from '@tollguard-stacks/express'
import * as h from '@tollguard-stacks/hono'
import { paymentHeaders } from '@tollguard-stacks/sdk'
import { createTollguardClient } from '@tollguard-stacks/sdk/buyer'
import { routeX402 } from '@tollguard-stacks/sdk/x402'
import { testnet } from '@tollguard-stacks/protocol'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
assert.equal(typeof routeX402,'function')
assert.equal(typeof createTollguardClient,'function')
assert.equal(testnet.chainId,2147483648)
const route={origin:'https://merchant.example',base:'http://127.0.0.1:1/internal/v1/'+'a'.repeat(64)+'/'+'b'.repeat(64),
 credential:'c'.repeat(64),path:'/daily',resource:'daily',version:1,amountSats:125n}
const app=express(), hono=new Hono()
const handler=()=>new Response('private')
app.get('/daily',e.protect(route,handler))
hono.get('/daily',h.protect(route,handler))
app.get('/v1/payments/:payId',e.paymentStatus(route))
hono.get('/v1/payments/:payId',h.paymentStatus(route))
const server=createServer(app).listen(0,'127.0.0.1')
try{
  await once(server,'listening')
  const address=server.address()
  assert.ok(address && typeof address==='object')
  for(const r of [await fetch('http://127.0.0.1:'+address.port+'/daily'),await hono.request('/daily')]){
    assert.equal(r.status,402)
    assert.equal(r.headers.get('cache-control'),paymentHeaders()['Cache-Control'])
    assert.match(r.headers.get('vary')??'',/payment-signature/i)
    assert.equal((await r.json()).amount,'125')
  }
}finally{server.close()}
`
  // Run the actual published snippets in a clean consumer with no workspace imports.
  const typed = ['consumer.ts']
  for (const name of names) {
    const guide = read(join(temp, 'node_modules', '@tollguard-stacks', name, 'README.md'))
    const blocks = [...guide.matchAll(/```(js|ts)\n([\s\S]*?)```/g)]
    assert.ok(blocks.length >= 2, 'Missing integration examples in ' + name)
    const dir = join(temp, name)
    mkdirSync(dir)
    for (const [i, [, language, code]] of blocks.entries()) {
      const adapter = name === 'express' || name === 'hono'
      const file = join(dir, adapter && i === 0 ? 'reports.mjs' : 'example-' + i + '.' + (language === 'ts' ? 'ts' : 'mjs'))
      const compare = name === 'protocol' && i === 1 ? `
import { requestHash as buyerHash } from '@tollguard-stacks/sdk/buyer'
import assert from 'node:assert/strict'
assert.equal(requestHash, buyerHash(url))
assert.equal(resourceHash, hash('sha256', 'daily:1'))
` : ''
      writeFileSync(file, code + compare)
      if (language === 'ts') typed.push(file)
      else run('node', [file], temp)
    }
  }
  writeFileSync(join(temp,'consumer.ts'),sample)
  run('node',['node_modules/typescript/bin/tsc','--noEmit','--strict','--target','ES2023','--module','NodeNext',...typed],temp)
  run('node',['consumer.ts'],temp)
  manifest.smoke={consumer:'clean npm install --ignore-scripts',typescript:'strict NodeNext',express:402,hono:402}
}finally{rmSync(temp,{recursive:true,force:true})}
for(const file of readdirSync('apps/dashboard/dist'))check(read('apps/dashboard/dist/'+file))
writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')
console.log('Validated',files.length,'tarballs, TypeScript, Express and Hono in',output)
