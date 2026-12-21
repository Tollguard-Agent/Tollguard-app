import {sandboxCases} from './test-sandbox.mjs'
import {hash} from 'node:crypto'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {execFile,execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {exercise,fixtures,actors,email,verify,op} from './write-cases.mjs'

const name='tg-writes-'+op.slice(0,12)
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim()
const image=docker('compose','images','-q','postgres')
const command=['exec','-i',name,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1']
function sql(input){
 return new Promise((resolve,reject)=>{
   const child=execFile('docker',command,(error,out,err)=>{
     if(error)return reject(new Error(err))
     resolve(out.trim())
   })
   child.stdin.end(input+'\n')
 })
}
// Loopback only. Hold tokens server-side and race separate HTTP clients.
async function http(reserve){
 const grants=[]
 const server=createServer(async(_req,res)=>{
   try{
     const grant=await reserve()
     grants.push(grant)
     res.writeHead(grant.token?200:409,{'Cache-Control':'private, no-store'})
     res.end(grant.token?'protected fixture':'replay')
   }catch{res.writeHead(500);res.end()}
 })
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
 try{
   const url='http://127.0.0.1:'+server.address().port+'/protected'
   const replies=await Promise.all(Array.from({length:12},async()=>{
     const r=await fetch(url)
     assert.equal(r.headers.get('cache-control'),'private, no-store')
     return r.status+':'+await r.text()
   }))
   assert.equal(replies.filter(x=>x==='200:protected fixture').length,1)
   assert.equal(replies.filter(x=>x==='409:replay').length,11)
   console.log('OK: 12 HTTP clients, one protected body and eleven 409 responses')
   return grants
 }finally{await new Promise(resolve=>server.close(resolve))}
}
docker('run','-d','--rm','--network','none','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust',image)
try{
 for(let i=0;i<60;i++){
   try{docker('exec',name,'pg_isready','-h','127.0.0.1','-U','postgres');break}catch{await sleep(250)}
 }
 const setup=readFileSync('infra/amplify-api/test-roles.sql','utf8').split('\\i migrations/')[0]
 await sql(setup+'ALTER TABLE auth."user" ADD COLUMN email text UNIQUE; COMMIT;')
 let activate
 for(const file of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort()){
   let migration=readFileSync('migrations/'+file,'utf8')
   if(file.endsWith('_sandbox_week.sql')){activate=migration;continue}
   if(file.endsWith('_sandbox_merchant.sql')){
     await sql(`INSERT INTO auth."user"(id) VALUES ('draft')`)
     migration=migration.replace(/(?<=\(')[0-9a-f]{64}(?=',')/,hash('sha256','draft'))
   }
   if(file.endsWith('_cloud_services.sql')){
     await sql(`INSERT INTO auth."user"(id) VALUES ('cloud-sponsor'),('cloud-observer')`)
     for(const role of ['sponsor','observer'])
       migration=migration.replace(new RegExp("[a-f0-9]{64}(?=','"+role+"')"),hash('sha256','cloud-'+role))
   }
   await sql('BEGIN;\n'+migration+'\nCOMMIT;')
 }
 await sql(actors.map(k=>"INSERT INTO auth.\"user\" VALUES('"+k+"','"+email(k)+"');").join('\n')+fixtures())
 const call=async(actor,fn,p)=>{
   try{
     const out=await sql(`BEGIN;SET LOCAL ROLE authenticated;
       SET LOCAL request.jwt.claims='{"sub":"${actor}"}';
       SELECT public.tg_${fn}('${JSON.stringify(p).replaceAll("'","''")}'::jsonb);COMMIT;`)
     return JSON.parse(out)
   }catch(e){
     const error=e.message.match(/ERROR:\s+([A-Z_]+)\s*\n/)?.[1]
     if(!error)throw e
     return {error}
   }
 }
 const draft={purchaseId:'2'.repeat(64),nonce:'3'.repeat(32),sourceHash:'4'.repeat(64)}
 const head=await call('cloud-sponsor','sponsor_head',{})
 assert.equal(head.sponsor,'ST1Z7NA08D626FD7CDF5WZ80T6AH4KG5PCBWHE05K',JSON.stringify(head))
 assert.equal(head.enabled,false)
 assert.equal((await call('cloud-observer','sponsor_head',{})).error,'ACCESS_DENIED')
 assert.equal((await call('draft','sandbox_window',{lane:'info',sourceHash:draft.sourceHash})).accepting,false)
 const preview=await call('draft','sandbox_draft',draft)
 assert.equal(preview.quoteOnly,true,JSON.stringify(preview))
 assert.equal(preview.accepting,false)
 assert.equal((await call('draft','sandbox_draft',draft)).replay,true)
 assert.equal((await call('api','sandbox_draft',draft)).error,'ACCESS_DENIED')
 assert.equal(await sql('SELECT count(*) FROM tollguard_private.offers'),'0')
 console.log('OK M14.2: independent identity, draft nonce, no payable offer')
 await sql('BEGIN;'+activate+'COMMIT;')
 const window=()=>call('draft','sandbox_window',{lane:'info',sourceHash:draft.sourceHash})
 const open=await window()
 assert.equal(open.accepting,true)
 assert.ok(Math.abs(Date.parse(open.until)-Date.now()-604800000)<30000)
 await sql('BEGIN;'+activate+'COMMIT;')
 assert.equal((await window()).until,open.until)
 await sql("UPDATE tollguard_private.sandbox_routes SET admit_until=clock_timestamp() WHERE sponsor='"+head.sponsor+"'")
 assert.equal((await window()).accepting,false)
 console.log('OK M14: 168 hours, no renewal, automatic closure')
 await exercise(call,{http,sql})
 await sql(verify(3))
 console.log('OK: committed ledger totals')
 await sandboxCases(sql,call)
}finally{docker('stop','-t','2',name)}
