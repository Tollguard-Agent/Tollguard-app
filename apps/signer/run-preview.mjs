// Uses workerd via Wrangler. No public route and no production credentials.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
process.umask(0o077)
const root='.secrets/edge-preview/'
const tmp=mkdtempSync(root+'local-')
const url='http://127.0.0.1:18947/health'
let server
try{
 if(await fetch(url).catch(()=>null))throw Error('PORT_BUSY')
 const args=['dev','--local','--port','18947','--ip','127.0.0.1']
 for(const role of ['api','sponsor','observer']){
  const dir='apps/worker/cloudflare/'
  const config=JSON.parse(readFileSync(dir+role+'-preview.jsonc'))
  config.main=resolve(dir,config.main)
  config.vars=JSON.parse(readFileSync(root+role+'.json'))
  const path=tmp+'/'+role+'.jsonc'
  writeFileSync(path,JSON.stringify(config))
  args.push('-c',path)
 }
 server=spawn(process.env.WRANGLER??'wrangler',args,{stdio:'ignore',detached:true})
 await once(server,'spawn')
 for(let i=0;i<80;i++){
  if(server.exitCode!==null)throw Error('WORKER_EXIT')
  const res=await fetch(url).catch(()=>null)
  if(res?.ok&&(await res.json()).preview===true)break
  await delay(250)
  if(i===79)throw Error('STARTUP_TIMEOUT')
 }
 const test=spawn(process.execPath,['apps/signer/test-edge.mjs'],{stdio:'inherit'})
 const [code]=await once(test,'exit')
 process.exitCode=code??1
 if(code===0)await import('./clean-preview.mjs')
}finally{
 if(server?.pid&&server.exitCode===null)process.kill(-server.pid,'SIGTERM')
 rmSync(tmp,{recursive:true,force:true})
}
