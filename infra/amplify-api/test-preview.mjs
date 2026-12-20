import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as test from './write-cases.mjs'
// Manual synthetic test only. Never give an application runtime these CLI permissions.
assert.equal(process.argv[2],'--create-and-remove-preview-fixtures')
const profile=['--profile','tollguard-dev','--region','us-east-2']
const branch=execFileSync('aws',['amplifygen3','branch','get','--name','infra-amplify-testnet',
 '--app','tollguard-api','--env','preview','--query','BranchArn','--output','text',...profile],{encoding:'utf8'}).trim()
assert.match(branch,/^arn:aws:amplifygen3:us-east-2:[0-9]{12}:app\/tollguard-api\/environment\/preview\/branch\/infra-amplify-testnet$/)
const args=['--branch-arn',branch,...profile]
const aws=(params,input)=>execFileSync('aws',['amplifygen3',...params,...args,'--output','json'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:60000})
const {BackendUrl:base,PublishableKey:apikey}=JSON.parse(aws(['backend','info']))
assert.match(base,/^https:\/\/[a-z0-9-]+--tollguard-api\.backend\.amplify\.app$/)
assert.ok(apikey)
const headers={apikey,origin:base.replace('.backend.amplify.app','.amplify.app')}
const sql=q=>aws(['db','query',q,'--psql','psql'])
const sessions={},emails=[]
const path='.cache/write-'+test.op.slice(0,12)+'.json'
fs.mkdirSync('.cache',{recursive:true})
const trace=()=>fs.writeFileSync(path,JSON.stringify({emails,cleanup:test.cleanup()}),{mode:0o600})
console.log(path)
const request=(url,extra={},opts={})=>fetch(base+url,{...opts,redirect:'error',headers:{...headers,...extra},signal:AbortSignal.timeout(18000)})
async function call(k,fn,p){
 const r=await request('/rest/rpc/tg_'+fn,{'content-type':'application/json',...sessions[k]},{method:'POST',body:JSON.stringify({p})})
 const body=await r.json().catch(()=>null)
 if(r.ok)return body
 if(!k&&[401,403].includes(r.status))return {error:'anonymous'}
 const message=body?.message
 if(!/^[A-Z_]+$/.test(message))console.log(fn,r.status,body?.code)
 return {error:message??String(r.status)}
}
let seeded=false
try{
 for(const op of ['issue','admit','claim','progress','observe','reserve','finish'])
 assert.equal((await call(null,op,{})).error,'anonymous')
 console.log('anon denied on all 7')
 for(const k of test.actors){
 const email=test.email(k),password=randomBytes(32).toString('hex')+'Aa!2'
 aws(['backend','user','create','--email',email,'--email-verified','--name','Tollguard preview test'],password+'\n')
 emails.push(email);trace()
 const r=await request('/auth/sign-in/email',{'content-type':'application/json'},{method:'POST',body:JSON.stringify({email,password})})
 assert.equal(r.status,200)
 const cookie=r.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
 const body=await (await request('/auth/token',{cookie})).json()
 assert.ok(body.token)
 sessions[k]={Authorization:'Bearer '+body.token}
 console.log('session',k)
 }
 sql(test.fixtures());seeded=true
 await test.exercise(call)
 sql(test.verify())
 sql("UPDATE tollguard_private.workloads SET revoked_at=now() WHERE operator_id='"+test.op+"'")
 assert.equal((await call('api','issue',{})).error,'ACCESS_DENIED')
 console.log('PASS ledger totals and revoked session')
}catch(e){process.exitCode=1;console.error('Preview verification failed',e.code??e.name)}
finally{
 try{if(seeded)sql(test.cleanup()); console.log('fixtures cleared')
 for(const email of emails)aws(['backend','user','delete','--email',email,'--yes'])
 if(emails.length)fs.unlinkSync(path)
 console.log('removed',emails.length)
 }catch(e){console.error('Check cleanup marker',path);process.exitCode=1}
}
